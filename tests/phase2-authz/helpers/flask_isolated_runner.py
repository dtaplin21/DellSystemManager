#!/usr/bin/env python3
"""Isolated Flask/browser checks. Stubs missing third-party modules. No real network."""

from __future__ import annotations

import json
import os
import sys
import types
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
AI_ROOT = ROOT / "ai_service"
sys.path.insert(0, str(AI_ROOT))
sys.path.insert(0, str(AI_ROOT / "browser_tools"))

os.environ.setdefault("OPENAI_API_KEY", "synthetic-phase2-openai-not-a-real-key")
os.environ.setdefault("BROWSER_ALLOWED_DOMAINS", "")
os.environ["DATABASE_URL"] = "postgresql://phase2_authz_mock:unused@127.0.0.1:1/phase2_authz_disposable_mock"


class _Dummy:
    def __init__(self, *args, **kwargs):
        pass

    def __call__(self, *args, **kwargs):
        return self

    def __getattr__(self, name):
        return _Dummy()

    def __iter__(self):
        return iter(())


def _ensure_module(name, **attrs):
    if name in sys.modules:
        return sys.modules[name]
    module = types.ModuleType(name)
    for key, value in attrs.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module


class FakeRequest:
    def __init__(self):
        self.json = None
        self.headers = {}
        self.method = "POST"
        self.path = "/"
        self.args = {}
        self.form = {}
        self.files = {}

    def get_json(self, silent=False):
        return self.json


class FakeFlask:
    def __init__(self, name):
        self.name = name
        self.routes = {}
        self.config = {}

    def route(self, rule, methods=None, **kwargs):
        methods = methods or ["GET"]

        def decorator(fn):
            for method in methods:
                self.routes[(rule, method.upper())] = fn
            return fn

        return decorator


RECORDED_CORS = {"args": None, "kwargs": None}


def fake_cors(app, *args, **kwargs):
    RECORDED_CORS["args"] = args
    RECORDED_CORS["kwargs"] = kwargs
    return app


def fake_jsonify(payload=None, **kwargs):
    if payload is None:
        payload = kwargs
    elif kwargs:
        payload = {**(payload if isinstance(payload, dict) else {"value": payload}), **kwargs}
    return payload


REQUEST = FakeRequest()


def install_flask_stubs():
    flask = _ensure_module("flask")
    flask.Flask = FakeFlask
    flask.request = REQUEST
    flask.jsonify = fake_jsonify
    flask.current_app = _Dummy()
    cors_mod = _ensure_module("flask_cors")
    cors_mod.CORS = fake_cors
    _ensure_module("dotenv", load_dotenv=lambda *a, **k: False)
    _ensure_module("openai")
    _ensure_module("requests")
    _ensure_module("fitz")
    _ensure_module("openpyxl")
    _ensure_module("redis")
    _ensure_module("crewai")
    _ensure_module("nest_asyncio", apply=lambda: None)
    _ensure_module("playwright")
    playwright_async = _ensure_module("playwright.async_api")
    playwright_async.Browser = _Dummy
    playwright_async.BrowserContext = _Dummy
    playwright_async.Page = _Dummy
    playwright_async.WebSocket = _Dummy
    playwright_async.async_playwright = lambda: _Dummy()

    class _BaseModel:
        def __init__(self, **kwargs):
            for key, value in kwargs.items():
                setattr(self, key, value)

    def _Field(default=None, **kwargs):
        return default

    pydantic = _ensure_module("pydantic")
    pydantic.BaseModel = _BaseModel
    pydantic.Field = _Field
    pydantic.PrivateAttr = _Field

    class _BaseTool:
        name = ""
        description = ""
        args_schema = None

        def __init__(self, *args, **kwargs):
            pass

    crewai_tools = _ensure_module("compat.crewai_tools", BaseTool=_BaseTool)
    sys.modules["compat.crewai_tools"] = crewai_tools

    document_processor = _ensure_module("document_processor")

    class DocumentProcessor:
        def __init__(self, *args, **kwargs):
            self.calls = []

        def analyze_documents(self, *args, **kwargs):
            CALLS.append({"op": "analyze_documents", "args": args, "kwargs": kwargs})
            return {"ok": True}

        def extract_data(self, document_path, extraction_type="qc_data"):
            CALLS.append({"op": "extract_data", "path": document_path, "extraction_type": extraction_type})
            return {"ok": True, "path": document_path}

    document_processor.DocumentProcessor = DocumentProcessor

    openai_service = _ensure_module("openai_service")

    class OpenAIService:
        def __init__(self, *args, **kwargs):
            pass

        def optimize_panel_layout(self, *args, **kwargs):
            CALLS.append({"op": "optimize_panel_layout"})
            return {"ok": True}

        def analyze_image(self, *args, **kwargs):
            CALLS.append({"op": "analyze_image", "kwargs": kwargs})
            return '{"panels":[],"detectedInfo":{}}'

        def extract_asbuilt_form_fields(self, *args, **kwargs):
            CALLS.append({"op": "extract_asbuilt_form_fields", "kwargs": kwargs})
            return {"panelNumber": "A-1"}

        def detect_defects_in_image(self, *args, **kwargs):
            CALLS.append({"op": "detect_defects_in_image", "kwargs": kwargs})
            return {"success": True, "defects": []}

        def create_panels_from_forms(self, *args, **kwargs):
            CALLS.append({"op": "create_panels_from_forms", "kwargs": kwargs})
            return {"panels": []}

    openai_service.OpenAIService = OpenAIService

    utils = _ensure_module("utils")
    utils.setup_logging = lambda: None
    utils.save_temp_file = lambda *a, **k: "/tmp/phase2-authz-temp"

    integration = _ensure_module("integration_layer")

    class Integration:
        def get_service_status(self):
            return {"available": False}

        def is_hybrid_ai_available(self):
            return True

        def analyze_documents_hybrid(self, *args, **kwargs):
            CALLS.append({"op": "analyze_documents_hybrid", "args": args, "kwargs": kwargs})
            return {"error": "disabled"}

        def automate_panel_population_from_defects(self, *args, **kwargs):
            CALLS.append({"op": "automate_panel_population_from_defects", "kwargs": kwargs})
            return {"success": True, "project_id": kwargs.get("project_id")}

        def chat_message_hybrid(self, *args, **kwargs):
            CALLS.append({"op": "chat_message_hybrid", "kwargs": kwargs, "args": args})
            return {
                "success": True,
                "response": "synthetic-flask-chat",
                "user_id": kwargs.get("user_id"),
            }

    integration.get_ai_integration = lambda: Integration()
    integration.run_async = lambda value: value

    telemetry = _ensure_module("telemetry")
    telemetry.get_telemetry = lambda: _Dummy()

    safety = _ensure_module("content_safety")

    class Safety:
        def validate_input(self, message):
            return True, None, None

        def validate_output(self, message, context=None):
            return True, None, {}

        def check_response_quality(self, message):
            return True, None

    safety.content_safety_checker = Safety()


CALLS = []
FLASK_APP = None


def load_flask_app():
    global FLASK_APP
    install_flask_stubs()
    import app as flask_app  # noqa: E402

    FLASK_APP = flask_app.app
    return flask_app


def invoke(rule, method, payload=None, headers=None):
    REQUEST.json = payload
    REQUEST.headers = headers or {}
    REQUEST.method = method
    REQUEST.path = rule
    handler = FLASK_APP.routes.get((rule, method))
    if handler is None:
        return {"status": 404, "body": {"error": "missing route"}}
    result = handler()
    status = 200
    body = result
    if isinstance(result, tuple):
        body = result[0]
        status = result[1]
    return {"status": status, "body": body, "calls": list(CALLS)}


def test_browser_allowlist():
    install_flask_stubs()
    from browser_tools.browser_config import BrowserSecurityConfig

    empty = BrowserSecurityConfig(allowed_domains=[])
    return {
        "example_allowed": empty.is_url_allowed("https://example.com"),
        "arbitrary_allowed": empty.is_url_allowed("https://evil.example.test/path"),
        "localhost_allowed": empty.is_url_allowed("http://localhost:3000"),
    }


def test_javascript_extraction():
    install_flask_stubs()
    evaluate_calls = []

    class FakePage:
        async def evaluate(self, script):
            evaluate_calls.append(script)
            return "evaluated"

        async def query_selector(self, selector):
            return None

        async def inner_text(self, selector):
            return ""

        async def content(self):
            return ""

        async def query_selector_all(self, selector):
            return []

    class FakeSession:
        def __init__(self):
            self.security = types.SimpleNamespace(log_actions=False)

        async def ensure_page(self, tab_id=None):
            return FakePage()

    class FakeManager:
        async def get_session(self, session_id, user_id=None):
            return FakeSession()

    from browser_tools.extraction_tool import BrowserExtractionTool
    import asyncio

    tool = BrowserExtractionTool(FakeManager())
    result = asyncio.run(
        tool._arun(action="javascript", selector="window.__phase2_pwned = true", session_id="default")
    )
    return {"result": result, "evaluate_calls": evaluate_calls}


def main():
    command = sys.argv[1] if len(sys.argv) > 1 else "all"
    output = {}
    if command == "flask-align":
        load_flask_app()
        owner_a_auth = {"Authorization": "Bearer synthetic-owner-a-token"}
        owner_b_auth = {"Authorization": "Bearer synthetic-owner-b-token"}
        project_a = "11111111-1111-4111-8111-111111111111"
        project_b = "22222222-2222-4222-8222-222222222222"
        owner_upload_path = os.environ.get("PHASE2_OWNER_UPLOAD_PATH") or ""
        leftover_path = os.environ.get("PHASE2_SHARED_ROOT_LEFTOVER_PATH") or ""
        CALLS.clear()
        output["owner_extract_owner_upload"] = invoke(
            "/extract",
            "POST",
            {"document_path": owner_upload_path, "project_id": project_a},
            owner_a_auth,
        )
        CALLS.clear()
        output["owner_analyze_owner_upload"] = invoke(
            "/analyze",
            "POST",
            {
                "documents": [{"path": owner_upload_path}],
                "project_id": project_a,
                "question": "read owner upload",
                "use_hybrid": False,
            },
            owner_a_auth,
        )
        CALLS.clear()
        output["foreign_extract_owner_upload"] = invoke(
            "/extract",
            "POST",
            {"document_path": owner_upload_path, "project_id": project_b},
            owner_b_auth,
        )
        CALLS.clear()
        output["foreign_analyze_owner_upload"] = invoke(
            "/analyze",
            "POST",
            {
                "documents": [{"path": owner_upload_path}],
                "project_id": project_b,
                "question": "read foreign upload",
                "use_hybrid": False,
            },
            owner_b_auth,
        )
        CALLS.clear()
        output["foreign_extract_shared_leftover"] = invoke(
            "/extract",
            "POST",
            {"document_path": leftover_path, "project_id": project_b},
            owner_b_auth,
        )
        CALLS.clear()
        output["owner_extract_shared_leftover_as_project_a"] = invoke(
            "/extract",
            "POST",
            {"document_path": leftover_path, "project_id": project_a},
            owner_a_auth,
        )
        print(json.dumps(output, default=str))
        return
    if command in ("all", "browser"):
        output["allowlist"] = test_browser_allowlist()
        output["javascript"] = test_javascript_extraction()
    if command in ("all", "flask", "flask-production"):
        if command == "flask-production":
            os.environ["NODE_ENV"] = "production"
        load_flask_app()
        output["cors"] = RECORDED_CORS
        output["health"] = invoke("/health", "GET")
        output["analyze_unauth"] = invoke(
            "/analyze",
            "POST",
            {"documents": [{"text": "secret"}], "user_id": "victim", "user_tier": "admin"},
            {},
        )
        CALLS.clear()
        output["extract_unauth"] = invoke(
            "/extract",
            "POST",
            {"document_path": "/etc/passwd", "user_id": "victim", "user_tier": "admin"},
            {},
        )
        CALLS.clear()
        outside = Path("/tmp/phase2-authz-outside-root.txt")
        outside.write_text("outside-root", encoding="utf-8")
        output["extract_outside_path"] = invoke(
            "/extract",
            "POST",
            {"document_path": str(outside), "user_id": "victim"},
            {"Authorization": "Bearer synthetic-owner-a-token"},
        )
        CALLS.clear()
        output["analyze_outside_path"] = invoke(
            "/analyze",
            "POST",
            {
                "documents": [{"path": str(outside), "text": "outside-root-analyze"}],
                "question": "analyze outside root",
                "use_hybrid": True,
            },
            {"Authorization": "Bearer synthetic-owner-a-token"},
        )
        CALLS.clear()
        upload_root = Path("/tmp/phase2-authz-upload-root")
        owner_a_dir = upload_root / "11111111-1111-4111-8111-111111111111"
        owner_b_dir = upload_root / "22222222-2222-4222-8222-222222222222"
        owner_a_dir.mkdir(parents=True, exist_ok=True)
        owner_b_dir.mkdir(parents=True, exist_ok=True)
        owner_a_file = owner_a_dir / "owner-a-secret.txt"
        owner_a_file.write_text("secret-document-a-upload", encoding="utf-8")
        unscoped_file = upload_root / "unscoped-secret.txt"
        unscoped_file.write_text("secret-document-a-unscoped", encoding="utf-8")
        os.environ["AI_UPLOAD_ROOT"] = str(upload_root)
        output["owner_a_upload_path"] = str(owner_a_file)
        output["unscoped_upload_path"] = str(unscoped_file)
        output["extract_owner_b_owner_a_file_with_own_project"] = invoke(
            "/extract",
            "POST",
            {
                "document_path": str(owner_a_file),
                "project_id": "22222222-2222-4222-8222-222222222222",
            },
            {"Authorization": "Bearer synthetic-owner-b-token"},
        )
        CALLS.clear()
        output["extract_owner_b_owner_a_file_without_project"] = invoke(
            "/extract",
            "POST",
            {"document_path": str(owner_a_file)},
            {"Authorization": "Bearer synthetic-owner-b-token"},
        )
        CALLS.clear()
        output["extract_owner_b_owner_a_file_with_foreign_project"] = invoke(
            "/extract",
            "POST",
            {
                "document_path": str(owner_a_file),
                "project_id": "11111111-1111-4111-8111-111111111111",
            },
            {"Authorization": "Bearer synthetic-owner-b-token"},
        )
        CALLS.clear()
        output["extract_owner_a_missing_project"] = invoke(
            "/extract",
            "POST",
            {"document_path": str(owner_a_file)},
            {"Authorization": "Bearer synthetic-owner-a-token"},
        )
        CALLS.clear()
        output["extract_owner_a_unscoped_path"] = invoke(
            "/extract",
            "POST",
            {
                "document_path": str(unscoped_file),
                "project_id": "11111111-1111-4111-8111-111111111111",
            },
            {"Authorization": "Bearer synthetic-owner-a-token"},
        )
        CALLS.clear()
        output["analyze_owner_b_owner_a_file_with_own_project"] = invoke(
            "/analyze",
            "POST",
            {
                "documents": [{"path": str(owner_a_file)}],
                "project_id": "22222222-2222-4222-8222-222222222222",
                "question": "read owner A upload",
                "use_hybrid": True,
            },
            {"Authorization": "Bearer synthetic-owner-b-token"},
        )
        CALLS.clear()
        output["analyze_owner_b_owner_a_file_without_project"] = invoke(
            "/analyze",
            "POST",
            {
                "documents": [{"path": str(owner_a_file)}],
                "question": "read owner A upload",
                "use_hybrid": True,
            },
            {"Authorization": "Bearer synthetic-owner-b-token"},
        )
        CALLS.clear()
        output["analyze_owner_b_owner_a_file_with_foreign_project"] = invoke(
            "/analyze",
            "POST",
            {
                "documents": [{"path": str(owner_a_file)}],
                "project_id": "11111111-1111-4111-8111-111111111111",
                "question": "read owner A upload",
                "use_hybrid": True,
            },
            {"Authorization": "Bearer synthetic-owner-b-token"},
        )
        CALLS.clear()
        output["analyze_owner_a_missing_project"] = invoke(
            "/analyze",
            "POST",
            {
                "documents": [{"path": str(owner_a_file)}],
                "question": "read owner A upload",
                "use_hybrid": True,
            },
            {"Authorization": "Bearer synthetic-owner-a-token"},
        )
        CALLS.clear()
        output["analyze_owner_a_unscoped_path"] = invoke(
            "/analyze",
            "POST",
            {
                "documents": [{"path": str(unscoped_file)}],
                "project_id": "11111111-1111-4111-8111-111111111111",
                "question": "read unscoped upload",
                "use_hybrid": True,
            },
            {"Authorization": "Bearer synthetic-owner-a-token"},
        )
        CALLS.clear()
        output["chat_owner_b_project_a"] = invoke(
            "/api/ai/chat",
            "POST",
            {
                "message": "Show owner A panels",
                "projectId": "11111111-1111-4111-8111-111111111111",
            },
            {"Authorization": "Bearer synthetic-owner-b-token"},
        )
        CALLS.clear()
        output["extract_geometry_owner_b_project_a"] = invoke(
            "/api/ai/extract-plan-geometry",
            "POST",
            {
                "project_id": "11111111-1111-4111-8111-111111111111",
                "documents": [{"id": "dddddddd-dddd-4ddd-8ddd-dddddddddddd", "textContent": "secret-document-a"}],
            },
            {"Authorization": "Bearer synthetic-owner-b-token"},
        )
        CALLS.clear()
        output["analyze_image_owner_b_project_a"] = invoke(
            "/api/ai/analyze-image",
            "POST",
            {
                "image_base64": "c3ludGhldGlj",
                "image_type": "image/png",
                "project_id": "11111111-1111-4111-8111-111111111111",
            },
            {"Authorization": "Bearer synthetic-owner-b-token"},
        )
        CALLS.clear()
        output["automate_panel_owner_b_project_a"] = invoke(
            "/api/ai/automate-panel-population",
            "POST",
            {
                "project_id": "11111111-1111-4111-8111-111111111111",
                "defect_data": {"note": "secret-layout-a"},
            },
            {"Authorization": "Bearer synthetic-owner-b-token"},
        )
        CALLS.clear()
        output["chat_body_identity"] = invoke(
            "/api/ai/chat",
            "POST",
            {
                "message": "hello",
                "user_id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
                "user_tier": "admin",
                "projectId": "11111111-1111-4111-8111-111111111111",
            },
            {"Authorization": "Bearer synthetic-owner-a-token"},
        )
        output["chat_unauth"] = invoke(
            "/api/ai/chat",
            "POST",
            {"message": "hello", "user_id": "victim"},
            {},
        )
        output["optimize_unauth"] = invoke(
            "/optimize-panels",
            "POST",
            {"panels": [], "user_id": "victim", "user_tier": "admin"},
            {},
        )
        owner_a_auth = {"Authorization": "Bearer synthetic-owner-a-token"}
        owner_b_auth = {"Authorization": "Bearer synthetic-owner-b-token"}
        project_a = "11111111-1111-4111-8111-111111111111"
        project_b = "22222222-2222-4222-8222-222222222222"
        omitted_and_foreign = [
            (
                "optimize_panels_omitted_project",
                "/optimize-panels",
                {"panels": [{"id": "panel-1"}], "strategy": "balanced"},
                owner_a_auth,
            ),
            (
                "optimize_panels_foreign_project",
                "/optimize-panels",
                {"panels": [{"id": "panel-1"}], "strategy": "balanced", "project_id": project_a},
                owner_b_auth,
            ),
            (
                "chat_omitted_project",
                "/api/ai/chat",
                {"message": "Show panels without a project"},
                owner_a_auth,
            ),
            (
                "hybrid_chat_omitted_project",
                "/hybrid/chat",
                {"message": "Show panels without a project"},
                owner_a_auth,
            ),
            (
                "hybrid_chat_foreign_project",
                "/hybrid/chat",
                {"message": "Show owner A panels", "project_id": project_a},
                owner_b_auth,
            ),
            (
                "detect_defects_omitted_project",
                "/api/ai/detect-defects",
                {"image_base64": "c3ludGhldGlj"},
                owner_a_auth,
            ),
            (
                "detect_defects_foreign_project",
                "/api/ai/detect-defects",
                {"image_base64": "c3ludGhldGlj", "project_id": project_a},
                owner_b_auth,
            ),
            (
                "analyze_image_omitted_project",
                "/api/ai/analyze-image",
                {"image_base64": "c3ludGhldGlj", "image_type": "image/png"},
                owner_a_auth,
            ),
            (
                "extract_asbuilt_omitted_project",
                "/api/ai/extract-asbuilt-fields",
                {"image_base64": "c3ludGhldGlj", "form_type": "panel_placement"},
                owner_a_auth,
            ),
            (
                "extract_asbuilt_foreign_project",
                "/api/ai/extract-asbuilt-fields",
                {
                    "image_base64": "c3ludGhldGlj",
                    "form_type": "panel_placement",
                    "project_id": project_a,
                },
                owner_b_auth,
            ),
            (
                "create_panels_omitted_project",
                "/api/ai/create-panels-from-forms",
                {"forms_data": [{"panelNumber": "A-1"}]},
                owner_a_auth,
            ),
            (
                "create_panels_foreign_project",
                "/api/ai/create-panels-from-forms",
                {"forms_data": [{"panelNumber": "A-1"}], "project_id": project_a},
                owner_b_auth,
            ),
        ]
        for key, rule, payload, headers in omitted_and_foreign:
            CALLS.clear()
            output[key] = invoke(rule, "POST", payload, headers)
        if command == "flask-production":
            CALLS.clear()
            output["production_synthetic_chat"] = invoke(
                "/api/ai/chat",
                "POST",
                {
                    "message": "hello",
                    "projectId": "11111111-1111-4111-8111-111111111111",
                },
                {"Authorization": "Bearer synthetic-owner-a-token"},
            )
            CALLS.clear()
            output["production_synthetic_analyze"] = invoke(
                "/analyze",
                "POST",
                {"documents": [{"text": "secret"}]},
                {"Authorization": "Bearer synthetic-owner-a-token"},
            )
    print(json.dumps(output, default=str))


if __name__ == "__main__":
    main()
