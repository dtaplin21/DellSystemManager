import asyncio
from pathlib import Path
import sys

import pytest

SERVICE_DIR = Path(__file__).resolve().parents[1]
if str(SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(SERVICE_DIR))

from hybrid_ai_architecture import DellSystemAIService, TaskComplexity


class _RecordingSessions:
    def __init__(self):
        self.calls = []

    async def get_session(self, session_id=None, user_id=None, auth_token=None, frontend_url=None):
        self.calls.append((user_id, auth_token))
        await asyncio.sleep(0.05)
        raise RuntimeError("browser disabled for isolation test")


class _FakeCostOptimizer:
    def analyze_task_complexity(self, *_args, **_kwargs):
        return TaskComplexity.SIMPLE

    def select_optimal_model(self, *_args, **_kwargs):
        return "gpt-6.3-astra"

    async def track_usage(self, *_args, **_kwargs):
        return None


class _FakeAgent:
    tools = []

    async def execute(self, *_args, **_kwargs):
        return "isolation-test"


def _make_service(sessions):
    service = DellSystemAIService.__new__(DellSystemAIService)
    service.browser_sessions = sessions
    service.openai_service = None
    service.tools = service._initialize_tools()
    service.cost_optimizer = _FakeCostOptimizer()
    service.get_orchestrator = lambda *_args, **_kwargs: (_ for _ in ()).throw(RuntimeError("skip workflow"))
    service._create_agent_for_task = lambda *_args, **_kwargs: _FakeAgent()
    return service


async def _chat(service, user_id, token):
    context = {
        "projectId": f"project-{user_id}",
        "panelLayoutUrl": "/dashboard/projects/demo/panel-layout",
        "frontendUrl": "http://localhost:3000",
    }
    return await service.handle_chat_message(
        user_id=user_id,
        user_tier="paid_user",
        message="Show the visual panel layout",
        context=context,
        tool_auth=token,
    )


@pytest.mark.asyncio
async def test_overlapping_requests_keep_each_users_token():
    sessions = _RecordingSessions()
    service = _make_service(sessions)
    token_a = "token-user-a"
    token_b = "token-user-b"

    await asyncio.gather(
        _chat(service, "user-a", token_a),
        _chat(service, "user-b", token_b),
    )

    recorded = {}
    for user_id, auth_token in sessions.calls:
        recorded.setdefault(user_id, []).append(auth_token)

    assert recorded.get("user-a") == [token_a]
    assert recorded.get("user-b") == [token_b]
    assert service.tools["browser_navigate"]._auth_token is None


@pytest.mark.asyncio
async def test_missing_token_does_not_reuse_previous_login():
    sessions = _RecordingSessions()
    service = _make_service(sessions)

    await _chat(service, "user-a", "token-user-a")
    await _chat(service, "user-b", None)

    recorded = {user_id: auth_token for user_id, auth_token in sessions.calls}
    assert recorded.get("user-a") == "token-user-a"
    assert recorded.get("user-b") is None
    assert service.tools["browser_navigate"]._auth_token is None


def test_request_tools_do_not_bind_shared_service_tools():
    sessions = _RecordingSessions()
    service = _make_service(sessions)
    request_tools = service._build_request_tools("token-user-a")
    assert request_tools["browser_navigate"]._auth_token == "token-user-a"
    assert service.tools["browser_navigate"]._auth_token is None
    assert request_tools["browser_navigate"] is not service.tools["browser_navigate"]
