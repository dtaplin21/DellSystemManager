from io import BytesIO
from pathlib import Path
import sys
from unittest.mock import Mock

import openpyxl
import pytest

SERVICE_DIR = Path(__file__).resolve().parents[1]
if str(SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(SERVICE_DIR))

from excel_rag import ExcelError, cosine_distance, read_tables, sanitize_forms, suggest


FORMS = sanitize_forms({
    "panel_placement": {
        "label": "Panel Placement",
        "fields": {
            "panelNumber": {"label": "Panel Number", "aliases": ["panel #"]},
            "dateTime": {"label": "Date & Time", "aliases": ["date"]},
        },
    }
})


def _workbook_bytes(sheets):
    book = openpyxl.Workbook()
    first = True
    for name, rows, state in sheets:
        sheet = book.active if first else book.create_sheet(name)
        first = False
        sheet.title = name
        sheet.sheet_state = state
        for row in rows:
            sheet.append(row)
    buffer = BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def test_read_tables_rejects_corrupt_files():
    with pytest.raises(ExcelError, match="could not be opened"):
        read_tables(b"this is not a workbook")


def test_read_tables_skips_hidden_sheets():
    content = _workbook_bytes([
        ("Hidden", [["Panel #", "Date"], ["P-9", "03/04/2026"]], "hidden"),
        ("Visible", [["Panel #", "Date", "Roll #"], ["P-1", "03/04/2026", "R-9"]], "visible"),
    ])
    tables = read_tables(content)
    assert len(tables) == 1
    assert tables[0]["sheet"] == "Visible"
    assert tables[0]["rows"][0]["cells"][0] == "P-1"


def test_read_tables_rejects_more_than_sixty_columns():
    headers = [f"Panel {i}" for i in range(61)]
    values = [f"P-{i}" for i in range(61)]
    content = _workbook_bytes([("Wide", [headers, values], "visible")])
    with pytest.raises(ExcelError, match="more than 60 columns"):
        read_tables(content)


def test_cosine_distance_ranks_nearer_vectors_first():
    query = [1.0, 0.0, 0.0]
    near = [0.9, 0.1, 0.0]
    far = [0.0, 1.0, 0.0]
    assert cosine_distance(query, near) < cosine_distance(query, far)


def _isolate_flask_env(monkeypatch):
    monkeypatch.setenv("NODE_ENV", "test")
    monkeypatch.setenv("PHASE2_AUTHZ_ISOLATED", "1")
    monkeypatch.setenv("OPENAI_API_KEY", "synthetic-excel-qa-openai-not-a-real-key")
    monkeypatch.setenv("DATABASE_URL", "postgresql://excel_qa_mock:unused@127.0.0.1:1/excel_qa_disposable_mock")
    monkeypatch.setenv("SUPABASE_DATABASE_URL", "postgresql://excel_qa_mock:unused@127.0.0.1:1/excel_qa_disposable_mock")
    monkeypatch.setenv("SUPABASE_URL", "https://excel-qa.example.test")
    monkeypatch.setenv("SUPABASE_KEY", "synthetic-excel-qa-anon-not-a-real-key")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "synthetic-excel-qa-anon-not-a-real-key")


def test_flask_excel_analyze_maps_workbook_errors_to_422(monkeypatch):
    _isolate_flask_env(monkeypatch)

    import app as flask_app
    from excel_rag import ExcelError

    def boom(*_args, **_kwargs):
        raise ExcelError("No table was found. Each table needs one row of column headings, such as Panel # and Date.")

    monkeypatch.setattr("excel_rag.analyze", boom)
    client = flask_app.app.test_client()
    response = client.post(
        "/api/ai/excel/analyze",
        json={
            "project_id": "11111111-1111-4111-8111-111111111111",
            "file_base64": "UEsDBBQAAAAIAA==",
            "forms": {},
        },
        headers={"Authorization": "Bearer synthetic-owner-a-token"},
    )
    assert response.status_code == 422
    assert "No table was found" in response.get_json()["error"]


def test_flask_excel_analyze_requires_a_bearer_token(monkeypatch):
    _isolate_flask_env(monkeypatch)

    import app as flask_app

    client = flask_app.app.test_client()
    response = client.post(
        "/api/ai/excel/analyze",
        json={
            "project_id": "11111111-1111-4111-8111-111111111111",
            "file_base64": "UEsDBBQAAAAIAA==",
        },
    )
    assert response.status_code == 401


def test_suggest_drops_unknown_duplicate_and_out_of_range_columns():
    table = {
        "sheet": "Placement",
        "title": "Panel Placement",
        "headers": ["Panel #", "Date"],
        "rows": [{"row": 2, "cells": ["P-1", "03/04/2026"]}],
    }
    client = Mock()
    client.chat.completions.create.return_value = Mock(
        choices=[Mock(message=Mock(content='{"form":"panel_placement","confidence":1.7,"columns":[{"index":0,"field":"panelNumber"},{"index":0,"field":"dateTime"},{"index":9,"field":"dateTime"},{"index":1,"field":"notAField"},{"index":1,"field":"dateTime"}]}'))]
    )
    result = suggest(client, table, {}, FORMS)
    assert result["formType"] == "panel_placement"
    assert result["columns"] == {"0": "panelNumber", "1": "dateTime"}
    assert result["confidence"] == 1.0
    client.chat.completions.create.assert_called_once()
