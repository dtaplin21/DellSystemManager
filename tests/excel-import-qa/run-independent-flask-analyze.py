#!/usr/bin/env python3
"""Independent Flask Excel analyze check on disposable Postgres with mocked OpenAI.

Never uses DATABASE_URL from the parent environment. Never binds 5432/5433/6543.
Does not call live OpenAI.
"""
from __future__ import annotations

import base64
import io
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SERVICE_DIR = ROOT / "ai_service"
MIGRATIONS_DIR = ROOT / "backend" / "db" / "migrations"
PG_BIN = Path("/Volumes/Postgres-3.0-19/Postgres.app/Contents/Versions/19/bin")
RESERVED_PORTS = {5432, 5433, 6543}
USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
PROJECT_A = "11111111-1111-4111-8111-111111111111"
PROJECT_B = "22222222-2222-4222-8222-222222222222"


def run(bin_path: Path, args: list[str]) -> None:
    result = subprocess.run([str(bin_path), *args], capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"{bin_path.name} failed: {result.stderr or result.stdout}")


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    if port in RESERVED_PORTS:
        raise RuntimeError(f"Refusing reserved port {port}")
    return port


def workbook_bytes() -> bytes:
    import openpyxl

    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = "Placement"
    sheet.append(["Panel Placement Log"])
    sheet.append(["Panel #", "Date", "Roll #"])
    sheet.append(["P-1", "03/04/2026", "R-9"])
    sheet.append(["P-2", "03/04/2026", "R-10"])
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


class FakeItem:
    def __init__(self, embedding):
        self.embedding = embedding


class FakeEmbReply:
    def __init__(self, data):
        self.data = data


class FakeEmbeddings:
    def __init__(self):
        self.calls = []

    def create(self, model, input):
        self.calls.append({"model": model, "count": len(input)})
        data = []
        for index, _text in enumerate(input):
            vector = [0.0] * 1536
            vector[0] = 1.0
            vector[1] = float(index + 1) / 1000.0
            data.append(FakeItem(vector))
        return FakeEmbReply(data)


class FakeMessage:
    def __init__(self, content):
        self.content = content


class FakeChoice:
    def __init__(self, content):
        self.message = FakeMessage(content)


class FakeChatReply:
    def __init__(self, content):
        self.choices = [FakeChoice(content)]


class FakeCompletions:
    def __init__(self):
        self.calls = []

    def create(self, **kwargs):
        self.calls.append({"model": kwargs.get("model")})
        payload = {
            "form": "panel_placement",
            "confidence": 0.93,
            "columns": [
                {"index": 0, "field": "panelNumber"},
                {"index": 1, "field": "dateTime"},
                {"index": 2, "field": "rollNumber"},
            ],
        }
        return FakeChatReply(json.dumps(payload))


class FakeChat:
    def __init__(self):
        self.completions = FakeCompletions()


class FakeClient:
    def __init__(self):
        self.embeddings = FakeEmbeddings()
        self.chat = FakeChat()


def apply_migrations(database_url: str) -> list[dict]:
    import psycopg2

    results = []
    files = sorted(path.name for path in MIGRATIONS_DIR.glob("*.sql"))
    connection = psycopg2.connect(database_url)
    connection.autocommit = True
    try:
        with connection.cursor() as cursor:
            for filename in files:
                sql = (MIGRATIONS_DIR / filename).read_text()
                try:
                    cursor.execute(sql)
                    results.append({"filename": filename, "status": "PASSED"})
                except Exception as error:
                    results.append({"filename": filename, "status": "FAILED", "error": str(error)})
                    break
            if results and results[-1]["status"] == "PASSED":
                cursor.execute((MIGRATIONS_DIR / "016_add_excel_import.sql").read_text())
                results.append({"filename": "016_add_excel_import.sql#rerun", "status": "PASSED"})
            cursor.execute("INSERT INTO users (id, email) VALUES (%s, %s), (%s, %s)",
                           (USER_A, "a@example.test", USER_B, "b@example.test"))
            cursor.execute(
                "INSERT INTO projects (id, user_id, name) VALUES (%s, %s, %s), (%s, %s, %s)",
                (PROJECT_A, USER_A, "Project A", PROJECT_B, USER_B, "Project B"),
            )
    finally:
        connection.close()
    return results


def privilege_checks(database_url: str) -> dict:
    import psycopg2

    connection = psycopg2.connect(database_url)
    connection.autocommit = True
    checks = {}
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT relname, relrowsecurity
                FROM pg_class
                WHERE relname IN ('excel_imports', 'excel_column_knowledge')
                ORDER BY relname
                """
            )
            checks["rls"] = [{"table": row[0], "enabled": row[1]} for row in cursor.fetchall()]
            cursor.execute(
                """
                SELECT table_name, grantee, privilege_type
                FROM information_schema.role_table_grants
                WHERE table_name IN ('excel_imports', 'excel_column_knowledge')
                ORDER BY table_name, grantee, privilege_type
                """
            )
            grants = [
                {"table": row[0], "grantee": row[1], "privilege": row[2]}
                for row in cursor.fetchall()
            ]
            checks["grants"] = grants
            checks["publicOrAnonGrants"] = [
                grant for grant in grants if grant["grantee"] in {"PUBLIC", "anon", "authenticated"}
            ]
            cursor.execute(
                """
                SELECT data_type, udt_name
                FROM information_schema.columns
                WHERE table_name = 'excel_column_knowledge' AND column_name = 'embedding'
                """
            )
            row = cursor.fetchone()
            checks["embeddingColumn"] = {"data_type": row[0], "udt_name": row[1]} if row else None
    finally:
        connection.close()
    return checks


def knowledge_state(database_url: str) -> dict:
    import psycopg2

    connection = psycopg2.connect(database_url)
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT count(*) FROM excel_column_knowledge")
            total = cursor.fetchone()[0]
            cursor.execute("SELECT count(*) FROM excel_column_knowledge WHERE embedding IS NOT NULL")
            embedded = cursor.fetchone()[0]
            cursor.execute(
                "SELECT cardinality(embedding) FROM excel_column_knowledge WHERE embedding IS NOT NULL LIMIT 1"
            )
            row = cursor.fetchone()
            cursor.execute("SELECT count(*) FROM excel_imports")
            imports = cursor.fetchone()[0]
            cursor.execute("SELECT count(*) FROM asbuilt_records")
            asbuilt = cursor.fetchone()[0]
        return {
            "knowledgeRows": total,
            "embeddedRows": embedded,
            "sampleDims": row[0] if row else None,
            "excelImports": imports,
            "asbuiltRecords": asbuilt,
        }
    finally:
        connection.close()


def post(client, payload, token=None):
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    response = client.post("/api/ai/excel/analyze", json=payload, headers=headers)
    body = response.get_json(silent=True) or {}
    return {
        "status": response.status_code,
        "error": body.get("error"),
        "tablesCount": len(body["tables"]) if isinstance(body.get("tables"), list) else None,
        "firstTable": (body.get("tables") or [None])[0] if isinstance(body.get("tables"), list) else None,
        "bodyKeys": sorted(body.keys()),
    }


def main() -> int:
    if not (PG_BIN / "initdb").exists():
        raise RuntimeError("Postgres.app binaries were not found")

    data_dir = tempfile.mkdtemp(prefix="excel-qa-flask-")
    port = free_port()
    report = {
        "port": port,
        "dataDir": data_dir,
        "migrations": [],
        "privileges": {},
        "analyze": {},
        "authz": {},
        "openai": "mocked",
        "liveOpenAI": False,
    }
    pg_ctl = PG_BIN / "pg_ctl"
    started = False
    try:
        run(PG_BIN / "initdb", ["-D", data_dir, "-U", "excelqa", "--auth=trust", "--no-instructions"])
        run(pg_ctl, [
            "-D", data_dir,
            "-l", str(Path(data_dir) / "postgres.log"),
            "-o", f"-p {port} -k {data_dir} -c listen_addresses=127.0.0.1",
            "-w", "start",
        ])
        started = True
        run(PG_BIN / "createdb", ["-h", "127.0.0.1", "-p", str(port), "-U", "excelqa", "excelqa"])
        database_url = f"postgresql://excelqa@127.0.0.1:{port}/excelqa"
        report["migrations"] = apply_migrations(database_url)
        if any(item["status"] != "PASSED" for item in report["migrations"]):
            print(json.dumps(report, indent=2, default=str))
            return 1
        report["privileges"] = privilege_checks(database_url)

        os.environ["NODE_ENV"] = "test"
        os.environ["PHASE2_AUTHZ_ISOLATED"] = "1"
        os.environ["DATABASE_URL"] = database_url
        os.environ["SUPABASE_DATABASE_URL"] = database_url
        os.environ["OPENAI_API_KEY"] = "synthetic-excel-qa-openai-not-a-real-key"
        os.environ["SUPABASE_URL"] = "https://excel-qa.example.test"
        os.environ["SUPABASE_KEY"] = "synthetic-excel-qa-anon-not-a-real-key"
        os.environ["SUPABASE_ANON_KEY"] = "synthetic-excel-qa-anon-not-a-real-key"
        os.environ.pop("EXCEL_MODEL", None)
        os.environ["OPENAI_MODEL"] = "gpt-6.3-astra"

        sys.path.insert(0, str(SERVICE_DIR))
        os.chdir(SERVICE_DIR)
        import excel_rag
        import app as flask_app

        fake = FakeClient()
        excel_rag._client = lambda: fake
        report["chatModelDefault"] = excel_rag.CHAT_MODEL
        report["maxContentLength"] = flask_app.app.config.get("MAX_CONTENT_LENGTH")

        client = flask_app.app.test_client()
        content = workbook_bytes()
        encoded = base64.b64encode(content).decode("ascii")
        forms = {
            "panel_placement": {
                "label": "Panel Placement",
                "fields": {
                    "panelNumber": {"label": "Panel Number", "aliases": ["panel #"]},
                    "dateTime": {"label": "Date & Time", "aliases": ["date"]},
                    "rollNumber": {"label": "Roll Number", "aliases": ["roll #"]},
                },
            }
        }

        report["authz"]["noToken"] = post(client, {
            "project_id": PROJECT_A,
            "file_base64": encoded,
            "forms": forms,
        })
        report["authz"]["foreignProject"] = post(client, {
            "project_id": PROJECT_B,
            "file_base64": encoded,
            "forms": forms,
        }, token="synthetic-owner-a-token")
        report["authz"]["corruptFile"] = post(client, {
            "project_id": PROJECT_A,
            "file_base64": base64.b64encode(b"not-a-workbook").decode("ascii"),
            "forms": forms,
        }, token="synthetic-owner-a-token")
        oversized = base64.b64encode(b"x" * (10 * 1024 * 1024 + 1)).decode("ascii")
        report["authz"]["decodedOver10MB"] = post(client, {
            "project_id": PROJECT_A,
            "file_base64": oversized,
            "forms": forms,
        }, token="synthetic-owner-a-token")

        started_at = time.time()
        try:
            analyze = post(client, {
                "project_id": PROJECT_A,
                "file_base64": encoded,
                "forms": forms,
            }, token="synthetic-owner-a-token")
            analyze["elapsedMs"] = int((time.time() - started_at) * 1000)
            analyze["exception"] = None
        except Exception as error:
            analyze = {
                "status": None,
                "error": str(error),
                "errorClass": type(error).__name__,
                "elapsedMs": int((time.time() - started_at) * 1000),
            }
        first = analyze.get("firstTable") or {}
        analyze["formType"] = first.get("formType")
        analyze["columns"] = first.get("columns")
        analyze["headers"] = first.get("headers")
        analyze["rowCount"] = len(first.get("rows") or [])
        analyze["confidence"] = first.get("confidence")
        if "firstTable" in analyze:
            del analyze["firstTable"]
        report["analyze"] = analyze
        report["openaiCalls"] = {
            "embedBatches": fake.embeddings.calls,
            "chatModels": [call["model"] for call in fake.chat.completions.calls],
        }
        report["databaseAfterAnalyze"] = knowledge_state(database_url)
        print(json.dumps(report, indent=2, default=str))
        success = (
            analyze.get("status") == 200
            and analyze.get("tablesCount") == 1
            and analyze.get("formType") == "panel_placement"
            and report["databaseAfterAnalyze"]["excelImports"] == 0
            and report["databaseAfterAnalyze"]["asbuiltRecords"] == 0
        )
        return 0 if success else 1
    finally:
        if started:
            subprocess.run([str(pg_ctl), "-D", data_dir, "-m", "fast", "-w", "stop"], capture_output=True)
        shutil.rmtree(data_dir, ignore_errors=True)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print(json.dumps({"fatal": type(error).__name__, "error": str(error)}), file=sys.stderr)
        sys.exit(1)
