from pathlib import Path
import sys

SERVICE_DIR = Path(__file__).resolve().parents[1]
if str(SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(SERVICE_DIR))

from auth_context import bind_tool_auth, extract_tool_auth_token, strip_auth_secrets


class _Tool:
    def __init__(self):
        self._auth_token = None
        self.default_headers = {"Authorization": "Bearer leaked", "X-Trace": "trace"}


def test_extract_prefers_dedicated_tool_auth():
    token = extract_tool_auth_token(
        {"tool_auth": "tool-secret", "context": {"auth_token": "context-secret"}},
        {"auth_token": "context-secret"},
    )
    assert token == "tool-secret"


def test_strip_auth_secrets_removes_login_tokens_from_prompt_context():
    cleaned = strip_auth_secrets(
        {
            "projectId": "proj-1",
            "auth_token": "login-secret",
            "nested": {"accessToken": "nested-secret", "keep": True},
        }
    )
    dumped = str(cleaned)
    assert "login-secret" not in dumped
    assert "nested-secret" not in dumped
    assert cleaned["projectId"] == "proj-1"
    assert cleaned["nested"]["keep"] is True


def test_bound_tool_sends_authorization_without_exposing_token_on_public_fields():
    tool = _Tool()
    bind_tool_auth({"panel": tool}, "secret")
    assert tool._auth_token == "secret"
    assert "Authorization" not in (tool.default_headers or {})
    assert "secret" not in str(tool.default_headers)
