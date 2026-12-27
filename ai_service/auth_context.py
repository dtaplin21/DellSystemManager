"""Keep login tokens out of model prompts while still passing them to tools."""

from __future__ import annotations

from typing import Any, Dict, Iterable, Optional

AUTH_CONTEXT_KEYS = {
    "auth_token",
    "authToken",
    "access_token",
    "accessToken",
    "token",
    "authorization",
    "Authorization",
    "tool_auth",
    "toolAuth",
}


def extract_tool_auth_token(payload: Optional[Dict[str, Any]] = None, context: Optional[Dict[str, Any]] = None) -> Optional[str]:
    sources: Iterable[Optional[Dict[str, Any]]] = (payload, context)
    for source in sources:
        if not isinstance(source, dict):
            continue
        for key in ("tool_auth", "toolAuth", "auth_token", "authToken", "access_token", "accessToken"):
            value = source.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
    return None


def strip_auth_secrets(value: Any) -> Any:
    if isinstance(value, dict):
        cleaned = {}
        for key, item in value.items():
            if key in AUTH_CONTEXT_KEYS:
                continue
            cleaned[key] = strip_auth_secrets(item)
        return cleaned
    if isinstance(value, list):
        return [strip_auth_secrets(item) for item in value]
    return value


def bind_tool_auth(tools: Optional[Dict[str, Any]], auth_token: Optional[str]) -> None:
    if not tools or not auth_token:
        return
    for tool in tools.values():
        if hasattr(tool, "_auth_token"):
            tool._auth_token = auth_token
        if hasattr(tool, "default_headers"):
            headers = dict(getattr(tool, "default_headers", {}) or {})
            headers.pop("Authorization", None)
            headers.pop("authorization", None)
            tool.default_headers = headers
