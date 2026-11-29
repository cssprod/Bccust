"""Unit tests for BC Parenting Log Python parser, anonymizer, analyzer, and exporters."""
import csv
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

# Allow running from repository root with unittest or pytest
REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from bc_custody_log.lib.analyzer import InfractionAnalyzer
from bc_custody_log.lib.exporter import (
    LEGAL_DISCLAIMER,
    export_csv,
    export_pdf,
    export_xlsx,
)
from bc_custody_log.lib.parser import (
    anonymize_text,
    chunk_messages,
    format_chunk_for_llm,
    parse_messages,
    parse_timestamp,
)


SAMPLE_INFRACTIONS = [
    {
        "timestamp": "2026-01-15 02:30 PM",
        "category": "Parenting Time Denial / Interference (FLA s. 61)",
        "severity": "High",
        "verbatim_quote": "You're not picking [Child] up this weekend, end of story.",
        "context_before_after": "Applicant confirmed Friday 5pm pickup; Respondent refused without alternate date.",
        "objective_summary": "On January 15, 2026, Respondent advised Applicant that scheduled weekend parenting time would not occur.",
    },
    {
        "timestamp": "2026-01-18 09:15 AM",
        "category": "Unilateral Major Decision (FLA s. 41)",
        "severity": "Medium",
        "verbatim_quote": "I already switched [Child] to a new clinic & cancelled Dr. Lee <no need to reply>.",
        "context_before_after": "Respondent informed Applicant after changing medical provider without prior consultation.",
        "objective_summary": "On January 18, 2026, Respondent reported changing [Child]'s medical clinic without consulting Applicant.",
    },
]


class TestParserAndAnonymizer(unittest.TestCase):
    def test_parse_imessage_and_multiline(self):
        raw = (
            "1/15/24, 2:30 PM - Alex: Confirming pickup at 5pm.\n"
            "Please bring Maya's backpack.\n"
            "1/15/24, 2:35 PM - Jordan: Not happening this weekend.\n"
        )
        msgs = parse_messages(raw)
        self.assertEqual(len(msgs), 2)
        self.assertEqual(msgs[0].sender, "Alex")
        self.assertIn("Please bring Maya's backpack.", msgs[0].body)
        self.assertEqual(msgs[0].timestamp, datetime(2024, 1, 15, 14, 30))
        self.assertEqual(msgs[1].sender, "Jordan")

    def test_parse_whatsapp_12h_and_24h_and_invisible_marks(self):
        raw = (
            "\ufeff[15/01/2024, 14:30:45] Jordan: \u200eMaya is staying here.\n"
            "[1/15/24, 3:05:10 PM] Alex: That is my scheduled weekend.\n"
            "01/16/24, 09:15 - Jordan: I changed her dentist already.\n"
        )
        msgs = parse_messages(raw)
        self.assertEqual(len(msgs), 3)
        self.assertEqual(msgs[0].timestamp, datetime(2024, 1, 15, 14, 30, 45))
        self.assertEqual(msgs[0].body, "Maya is staying here.")
        self.assertEqual(msgs[1].timestamp, datetime(2024, 1, 15, 15, 5, 10))
        self.assertEqual(msgs[2].timestamp, datetime(2024, 1, 16, 9, 15))

    def test_parse_iso_and_sms_and_chronological_sort(self):
        raw = (
            "Jan 16, 2024 8:00 AM - Jordan: Second message chronologically\n"
            "2024-01-15 14:30:00 - Alex: First message chronologically\n"
        )
        msgs = parse_messages(raw)
        self.assertEqual(len(msgs), 2)
        self.assertEqual(msgs[0].sender, "Alex")
        self.assertEqual(msgs[1].sender, "Jordan")

    def test_anonymizer_redacts_sender_and_body_longest_first(self):
        aliases = {
            "Alex Chen": "[Applicant]",
            "Alex": "[Applicant]",
            "Jordan": "[Respondent]",
            "Maya": "[Child]",
        }
        raw = (
            "1/15/24, 2:30 PM - Alex Chen: Hi Jordan, is Maya ready for pickup?\n"
            "1/15/24, 2:32 PM - Jordan: No, alex, Maya's staying with me.\n"
        )
        msgs = parse_messages(raw, sender_aliases=aliases)
        self.assertEqual(len(msgs), 2)
        self.assertEqual(msgs[0].sender, "[Applicant]")
        self.assertEqual(msgs[0].body, "Hi [Respondent], is [Child] ready for pickup?")
        self.assertEqual(msgs[1].sender, "[Respondent]")
        self.assertEqual(msgs[1].body, "No, [Applicant], [Child]'s staying with me.")
        self.assertNotIn("Alex", msgs[0].body)
        self.assertNotIn("Maya", msgs[1].body)

    def test_anonymize_text_respects_word_boundaries(self):
        text = "Al asked Maya about Mayfield school and Alex."
        out = anonymize_text(text, {"Al": "[Applicant]", "Maya": "[Child]"})
        self.assertEqual(out, "[Applicant] asked [Child] about Mayfield school and Alex.")

    def test_chunk_messages_and_format(self):
        lines = [f"2024-01-15 10:{i:02d}:00 - Alex: Msg {i}" for i in range(12)]
        msgs = parse_messages("\n".join(lines))
        chunks = chunk_messages(msgs, chunk_size=5, overlap=2)
        self.assertEqual(len(chunks), 4)
        self.assertEqual(len(chunks[0]), 5)
        self.assertEqual(chunks[1][0].body, "Msg 3")
        formatted = format_chunk_for_llm(chunks[0])
        self.assertIn("[2024-01-15 10:00 AM] Alex: Msg 0", formatted)

    def test_parse_timestamp_invalid_returns_none(self):
        self.assertIsNone(parse_timestamp("not-a-date", "99:99"))


class TestAnalyzer(unittest.TestCase):
    def test_verify_quotes_filters_hallucinations(self):
        class _DummyClient:
            def generate(self, **kwargs):
                return {
                    "response": json.dumps(
                        {
                            "infractions": [
                                {
                                    "timestamp": "2026-01-15 02:30 PM",
                                    "category": "Parenting Time Denial / Interference (FLA s. 61)",
                                    "severity": "High",
                                    "verbatim_quote": "You cannot pick [Child] up.",
                                    "context_before_after": "Pickup dispute.",
                                    "objective_summary": "Respondent denied pickup.",
                                },
                                {
                                    "timestamp": "2026-01-15 02:31 PM",
                                    "category": "Gatekeeping / Alienation (FLA s. 37)",
                                    "severity": "Low",
                                    "verbatim_quote": "This hallucinated quote is not in source.",
                                    "context_before_after": "None",
                                    "objective_summary": "Should be filtered.",
                                },
                            ]
                        }
                    )
                }

        analyzer = InfractionAnalyzer(client=_DummyClient())
        source = "[2026-01-15 02:30 PM] [Respondent]: You cannot pick [Child] up."
        verified = analyzer.analyze_all([source], source)
        self.assertEqual(len(verified), 1)
        self.assertEqual(verified[0]["verbatim_quote"], "You cannot pick [Child] up.")


class TestExporters(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.case_info = {
            "case_name": "Chen v. Taylor — Parenting Log",
            "court": "BC Provincial Court",
            "file_number": "PC-FAM-2026-0142",
        }

    def tearDown(self):
        self.tmp.cleanup()

    def test_export_csv(self):
        out_path = os.path.join(self.tmp.name, "exhibits.csv")
        returned = export_csv(SAMPLE_INFRACTIONS, out_path)
        self.assertEqual(returned, out_path)
        with open(out_path, "r", encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["exhibit_number"], "EX-01")
        self.assertEqual(rows[0]["severity"], "High")
        self.assertEqual(rows[1]["exhibit_number"], "EX-02")
        self.assertIn("Dr. Lee", rows[1]["verbatim_quote"])

    def test_export_xlsx(self):
        import openpyxl

        out_path = os.path.join(self.tmp.name, "exhibits.xlsx")
        returned = export_xlsx(SAMPLE_INFRACTIONS, out_path)
        self.assertEqual(returned, out_path)
        wb = openpyxl.load_workbook(out_path)
        ws = wb.active
        headers = [cell.value for cell in ws[1]]
        self.assertEqual(
            headers,
            [
                "Exhibit #",
                "Date & Time",
                "BC FLA Category",
                "Severity",
                "Verbatim Quote",
                "Context / Before-After",
                "Objective Summary",
            ],
        )
        self.assertEqual(ws.max_row, 3)
        self.assertEqual(ws.cell(row=2, column=1).value, "EX-01")
        self.assertEqual(ws.cell(row=3, column=4).value, "Medium")

    def test_export_pdf(self):
        out_path = os.path.join(self.tmp.name, "exhibits.pdf")
        returned = export_pdf(SAMPLE_INFRACTIONS, out_path, self.case_info)
        self.assertEqual(returned, out_path)
        data = Path(out_path).read_bytes()
        self.assertTrue(data.startswith(b"%PDF-"))
        self.assertGreater(len(data), 1500)
        self.assertIn("BC Provincial or Supreme Court", LEGAL_DISCLAIMER)


if __name__ == "__main__":
    unittest.main()
