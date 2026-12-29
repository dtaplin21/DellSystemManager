from io import BytesIO
from pathlib import Path
import sys

import openpyxl
import pytest

SERVICE_DIR = Path(__file__).resolve().parents[1]
if str(SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(SERVICE_DIR))

from excel_rag import ExcelError, cosine_distance, read_tables, sanitize_forms


def _workbook_bytes(rows, sheet_name="Placement"):
    book = openpyxl.Workbook()
    sheet = book.active
    sheet.title = sheet_name
    for row in rows:
        sheet.append(row)
    buffer = BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def test_sanitize_forms_keeps_only_known_fields():
    cleaned = sanitize_forms({
        "panel_placement": {
            "label": "Panel Placement",
            "fields": {
                "panelNumber": {"label": "Panel Number", "aliases": ["panel #", "x" * 80]},
                "invented": {"label": "Ignore me"},
            },
        },
        "not_a_form": {"label": "Nope", "fields": {"secret": {"label": "Secret"}}},
    })
    assert set(cleaned) == {
        "panel_placement",
        "panel_seaming",
        "non_destructive",
        "trial_weld",
        "repairs",
        "destructive",
    }
    assert "invented" not in cleaned["panel_placement"]["fields"]
    assert cleaned["panel_placement"]["fields"]["panelNumber"]["aliases"][1] == "x" * 40
    assert "not_a_form" not in cleaned


def test_cosine_distance_is_zero_for_identical_vectors():
    vector = [0.2, 0.4, 0.4]
    assert cosine_distance(vector, vector) == pytest.approx(0.0)
    assert cosine_distance(vector, [0.0, 0.0, 0.0]) == 1.0


def test_read_tables_finds_a_headed_placement_sheet():
    content = _workbook_bytes([
        ["Panel Placement Log"],
        ["Panel #", "Date", "Roll #"],
        ["P-1", "03/04/2026", "R-9"],
        ["P-2", "03/04/2026", "R-10"],
    ])
    tables = read_tables(content)
    assert len(tables) == 1
    assert tables[0]["headers"][:3] == ["Panel #", "Date", "Roll #"]
    assert len(tables[0]["rows"]) == 2
    assert tables[0]["rows"][0]["cells"][0] == "P-1"


def test_read_tables_rejects_files_over_10_mb():
    with pytest.raises(ExcelError, match="larger than 10 MB"):
        read_tables(b"x" * (10 * 1024 * 1024 + 1))


def test_read_tables_rejects_workbooks_without_a_heading_row():
    content = _workbook_bytes([
        ["just", "some", "notes"],
        ["without", "qc", "headings"],
    ])
    with pytest.raises(ExcelError, match="No table was found"):
        read_tables(content)
