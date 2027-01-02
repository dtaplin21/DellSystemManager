#!/usr/bin/env bash
# Boot an isolated localhost stack for CI browser tests.
# Production hosts and the production Supabase project are refused.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ "${CI:-}" != "true" && "${CI_E2E_ALLOW_LOCAL:-}" != "1" ]]; then
  echo "This boot script is for CI. Set CI_E2E_ALLOW_LOCAL=1 to run it on this machine."
  exit 1
fi

LOG_DIR="${RUNNER_TEMP:-/tmp}/dsm-ci-e2e"
mkdir -p "$LOG_DIR"

PRODUCTION_MARKERS='dellsystemmanager\.vercel\.app|geosyntec-backend-ugea\.onrender\.com|geosyntec-backend\.onrender\.com|chfdozvsvltdmglcuoqf'

refuse_production() {
  local value="${1:-}"
  local label="$2"
  if [[ -n "$value" ]] && printf '%s' "$value" | grep -Eiq "$PRODUCTION_MARKERS"; then
    echo "$label refused the production host."
    exit 1
  fi
}

for candidate in \
  "${PLAYWRIGHT_TEST_BASE_URL:-}" \
  "${STAGING_BASE_URL:-}" \
  "${PLAYWRIGHT_BACKEND_URL:-}" \
  "${STAGING_BACKEND_URL:-}" \
  "${PLAYWRIGHT_AI_SERVICE_URL:-}" \
  "${STAGING_AI_SERVICE_URL:-}" \
  "${PLAYWRIGHT_SUPABASE_URL:-}" \
  "${STAGING_SUPABASE_URL:-}" \
  "${NEXT_PUBLIC_SUPABASE_URL:-}" \
  "${SUPABASE_URL:-}" \
  "${DATABASE_URL:-}"; do
  refuse_production "$candidate" "Inherited CI environment"
done

redact_log() {
  sed -E 's/((KEY|SECRET|PASSWORD|TOKEN|ANON)[A-Z_]*=).*/\1***/I'
}

dump_logs() {
  echo "----- backend log -----"
  tail -n 80 "$LOG_DIR/backend.log" 2>/dev/null | redact_log || true
  echo "----- frontend log -----"
  tail -n 80 "$LOG_DIR/frontend.log" 2>/dev/null | redact_log || true
  echo "----- ai log -----"
  tail -n 80 "$LOG_DIR/ai.log" 2>/dev/null | redact_log || true
  echo "----- worker log -----"
  tail -n 40 "$LOG_DIR/worker.log" 2>/dev/null | redact_log || true
  echo "----- supabase start log -----"
  tail -n 40 "$LOG_DIR/supabase-start.log" 2>/dev/null | redact_log || true
}

wait_for_url() {
  local url="$1"
  local label="$2"
  local attempts="${3:-90}"
  local i
  for i in $(seq 1 "$attempts"); do
    if curl -fsS --max-time 5 "$url" >/dev/null 2>&1; then
      echo "$label is up"
      return 0
    fi
    sleep 2
  done
  echo "$label did not become ready: $url"
  dump_logs
  return 1
}

status_var() {
  local key="$1"
  local line value
  line="$(grep -E "^(export )?${key}=" "$STATUS_FILE" | tail -n 1 || true)"
  line="${line#export }"
  value="${line#*=}"
  value="${value%\"}"
  value="${value#\"}"
  printf '%s' "$value"
}

first_status_var() {
  local key value
  for key in "$@"; do
    value="$(status_var "$key")"
    if [[ -n "$value" ]]; then
      printf '%s' "$value"
      return 0
    fi
  done
  printf ''
}

append_github_env() {
  local key="$1"
  local value="$2"
  if [[ -n "${GITHUB_ENV:-}" ]]; then
    {
      printf '%s<<EOF\n' "$key"
      printf '%s\n' "$value"
      printf 'EOF\n'
    } >> "$GITHUB_ENV"
  fi
}

if ! command -v redis-cli >/dev/null 2>&1; then
  echo "redis-cli is required for local CI E2E."
  exit 1
fi

if ! redis-cli ping >/dev/null 2>&1; then
  redis-server --daemonize yes --port 6379
  sleep 1
fi
if ! redis-cli ping >/dev/null 2>&1; then
  echo "Redis did not start."
  exit 1
fi
echo "Redis is up"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required to start local Supabase for CI E2E."
  exit 1
fi

echo "Starting local Supabase"
if ! npx supabase start -x studio,imgproxy,edge-runtime,logflare,vector >"$LOG_DIR/supabase-start.log" 2>&1; then
  echo "Local Supabase failed to start."
  dump_logs
  exit 1
fi

STATUS_FILE="$(mktemp)"
if ! npx supabase status -o env > "$STATUS_FILE"; then
  echo "Local Supabase status failed."
  rm -f "$STATUS_FILE"
  dump_logs
  exit 1
fi

API_URL="$(first_status_var API_URL SUPABASE_URL)"
DB_URL="$(first_status_var DB_URL DATABASE_URL)"
ANON_KEY="$(first_status_var ANON_KEY PUBLISHABLE_KEY SUPABASE_ANON_KEY)"
SERVICE_ROLE_KEY="$(first_status_var SERVICE_ROLE_KEY SECRET_KEY SUPABASE_SERVICE_ROLE_KEY)"
JWT_SECRET="$(first_status_var JWT_SECRET SUPABASE_JWT_SECRET)"
rm -f "$STATUS_FILE"

if [[ -z "$API_URL" || -z "$DB_URL" || -z "$ANON_KEY" || -z "$SERVICE_ROLE_KEY" ]]; then
  echo "Local Supabase status did not include the Auth and database values needed for CI."
  exit 1
fi

if [[ -f "$LOG_DIR/supabase-start.log" ]]; then
  redact_log < "$LOG_DIR/supabase-start.log" > "$LOG_DIR/supabase-start.redacted.log"
  mv "$LOG_DIR/supabase-start.redacted.log" "$LOG_DIR/supabase-start.log"
fi

refuse_production "$API_URL" "Local Supabase API"
refuse_production "$DB_URL" "Local Supabase database"

case "$API_URL" in
  http://127.0.0.1:*|http://localhost:*) ;;
  *)
    echo "Local Supabase API must stay on localhost."
    exit 1
    ;;
esac

export DATABASE_URL="$DB_URL"
export SUPABASE_URL="$API_URL"
export SUPABASE_ANON_KEY="$ANON_KEY"
export SUPABASE_KEY="$ANON_KEY"
export SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY"
export SUPABASE_JWT_SECRET="${JWT_SECRET:-}"
export PGSSLMODE=disable
export SUPABASE_CONNECTION_MODE=auto
export NODE_ENV=development
export PORT=8003
export FRONTEND_URL=http://localhost:3000
export CORS_ORIGIN=http://localhost:3000
export REDIS_URL=redis://127.0.0.1:6379
export REDIS_HOST=127.0.0.1
export REDIS_PORT=6379
export JWT_SECRET="${JWT_SECRET:-$(openssl rand -hex 32)}"
export COOKIE_SECRET="${COOKIE_SECRET:-$(openssl rand -hex 32)}"
export OPENAI_API_KEY="${OPENAI_API_KEY:FAKE_PLACEHOLDER}"
export AI_SERVICE_URL=http://localhost:5001
export NEXT_PUBLIC_BACKEND_URL=http://localhost:8003
export NEXT_PUBLIC_AI_SERVICE_URL=http://localhost:5001
export NEXT_PUBLIC_SUPABASE_URL="$API_URL"
export NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY"
export NEXT_PUBLIC_FRONTEND_URL=http://localhost:3000
export PLAYWRIGHT_TEST_BASE_URL=http://localhost:3000
export PLAYWRIGHT_BACKEND_URL=http://localhost:8003
export PLAYWRIGHT_AI_SERVICE_URL=http://localhost:5001
export PLAYWRIGHT_SUPABASE_URL="$API_URL"
export PLAYWRIGHT_SKIP_WEBSERVER=1
export SKIP_AI_DEPS=true
export RUN_LIVE_AI_TESTS="${RUN_LIVE_AI_TESTS:-false}"

if [[ -z "${TEST_USER_EMAIL:-}" ]]; then
  export TEST_USER_EMAIL="ci-e2e@localhost.test"
fi
if [[ -z "${TEST_USER_PASSWORD:-}" ]]; then
  export TEST_USER_PASSWORD="$(openssl rand -hex 16)"
fi

refuse_production "$NEXT_PUBLIC_SUPABASE_URL" "Frontend Supabase URL"
refuse_production "$DATABASE_URL" "CI database URL"

cat > "$ROOT/frontend/.env.local" <<EOF
NEXT_PUBLIC_BACKEND_URL=http://localhost:8003
NEXT_PUBLIC_AI_SERVICE_URL=http://localhost:5001
NEXT_PUBLIC_SUPABASE_URL=${API_URL}
NEXT_PUBLIC_SUPABASE_ANON_KEY=${ANON_KEY}
NEXT_PUBLIC_FRONTEND_URL=http://localhost:3000
NEXT_PUBLIC_APP_NAME=Dell System Manager
NEXT_PUBLIC_APP_VERSION=1.0.0
EOF

echo "Starting backend"
node backend/server.js >"$LOG_DIR/backend.log" 2>&1 &
echo $! > "$LOG_DIR/backend.pid"
wait_for_url "http://127.0.0.1:8003/health" "Backend" 90

echo "Creating local CI test user"
CREATE_LOCAL_CI_TEST_USER=1 node backend/scripts/create-test-user.js

echo "Starting frontend"
(cd frontend && npm run dev) >"$LOG_DIR/frontend.log" 2>&1 &
echo $! > "$LOG_DIR/frontend.pid"

echo "Starting AI service"
node scripts/start-ai-service.js >"$LOG_DIR/ai.log" 2>&1 &
echo $! > "$LOG_DIR/ai.pid"

echo "Starting worker"
node backend/workers/start-worker.js >"$LOG_DIR/worker.log" 2>&1 &
echo $! > "$LOG_DIR/worker.pid"

wait_for_url "http://127.0.0.1:3000/login" "Frontend" 150
wait_for_url "http://127.0.0.1:5001/health" "AI service" 120

append_github_env PLAYWRIGHT_TEST_BASE_URL "http://localhost:3000"
append_github_env PLAYWRIGHT_BACKEND_URL "http://localhost:8003"
append_github_env PLAYWRIGHT_AI_SERVICE_URL "http://localhost:5001"
append_github_env PLAYWRIGHT_SUPABASE_URL "$API_URL"
append_github_env NEXT_PUBLIC_SUPABASE_URL "$API_URL"
append_github_env NEXT_PUBLIC_SUPABASE_ANON_KEY "$ANON_KEY"
append_github_env NEXT_PUBLIC_BACKEND_URL "http://localhost:8003"
append_github_env NEXT_PUBLIC_AI_SERVICE_URL "http://localhost:5001"
append_github_env PLAYWRIGHT_SKIP_WEBSERVER "1"
append_github_env TEST_USER_EMAIL "$TEST_USER_EMAIL"
append_github_env TEST_USER_PASSWORD "$TEST_USER_PASSWORD"
append_github_env RUN_LIVE_AI_TESTS "$RUN_LIVE_AI_TESTS"
append_github_env DATABASE_URL "$DATABASE_URL"
append_github_env SUPABASE_URL "$SUPABASE_URL"
append_github_env SUPABASE_ANON_KEY "$SUPABASE_ANON_KEY"
append_github_env SUPABASE_SERVICE_ROLE_KEY "$SUPABASE_SERVICE_ROLE_KEY"

echo "Local CI stack is ready on localhost"
