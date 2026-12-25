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
            CALLS.append({"op": "analyze_documents_hybrid", "kwargs": kwargs})
            return {"error": "disabled"}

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
    if command in ("all", "browser"):
        output["allowlist"] = test_browser_allowlist()
        output["javascript"] = test_javascript_extraction()
    if command in ("all", "flask"):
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
    print(json.dumps(output, default=str))


if __name__ == "__main__":
    main()
