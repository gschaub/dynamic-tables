"""Fixture writer tests with a synthetic WordPress REST state model."""

import copy
import json
from pathlib import Path
import tempfile
import unittest

import plan
import seed


class ScratchWordPress:
    actor = 23
    url = "https://fixtures.invalid/example/"

    def __init__(self):
        self.documents = {}
        self.tables = {}
        self.writes = []
        self.lose_response = None

    def find(self, doc):
        return copy.deepcopy(self.documents.get(doc["key"]))

    def inventory(self):
        return copy.deepcopy(list(self.tables.values()))

    def table(self, table_id):
        return copy.deepcopy(self.tables[table_id])

    def maybe_disconnect(self, kind):
        if self.lose_response == kind:
            self.lose_response = None
            raise TimeoutError("Simulated committed write with lost response")

    def add_document(self, doc, content):
        key = doc["key"]
        self.writes.append(("add_document", key))
        record = {"id": len(self.documents) + 40, "slug": doc["create_draft"]["slug"],
                  "type": doc["type"], "author": self.actor, "status": "draft",
                  "title": {"raw": doc["create_draft"]["title"]}, "content": {"raw": content}}
        if "excerpt" in doc["create_draft"]:
            record["excerpt"] = {"raw": doc["create_draft"]["excerpt"]}
        if doc["sync"]:
            record["wp_pattern_sync_status"] = "unsynced" if doc["sync"] == "unsynced" else ""
        self.documents[key] = record
        self.maybe_disconnect("document")
        return copy.deepcopy(record)

    def add_table(self, payload):
        key = len(self.tables) + 70
        self.writes.append(("add_table", key))
        record = copy.deepcopy(payload)
        record["id"] = key
        self.tables[key] = record
        self.maybe_disconnect("table")
        return copy.deepcopy(record)

    def save_document(self, doc, old, content):
        key = doc["key"]
        self.writes.append(("save_document", key))
        record = self.documents[key]
        record.update(status=doc["status"], content={"raw": content}, link=self.url + record["slug"])
        self.maybe_disconnect("save")
        return copy.deepcopy(record)


class WriterTest(unittest.TestCase):
    def setUp(self):
        catalog = json.loads(Path(__file__).with_name("catalog-v1.json").read_text(encoding="utf-8"))
        self.compiled = plan.compile_plan(catalog, "regression")
        self.wp = ScratchWordPress()
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.receipt = Path(self.temporary.name) / "run.json"

    def writer(self, action="apply"):
        return seed.Writer(self.compiled, self.wp, self.receipt, "disposable", action)

    def test_read_only_preview_then_seed_verify_and_noop_retry(self):
        self.assertEqual(self.writer("preview").run()["tables_present"], 0)
        self.assertFalse(self.receipt.exists())
        self.writer().run()
        self.assertEqual(len(self.wp.documents), 10)
        self.assertEqual(len(self.wp.tables), 9)
        self.assertEqual(self.wp.documents["editor-lab"]["status"], "draft")
        self.assertEqual(self.wp.documents["orientation-pattern"]["wp_pattern_sync_status"], "unsynced")
        self.assertIn("dtbk-fixture", self.wp.documents["orientation-pattern"]["excerpt"]["raw"])
        self.assertTrue(self.wp.documents["orientation-pattern"]["content"]["raw"]
                        .startswith("<!-- wp:dynamic-table-blocks/"))
        self.assertIn('"ref":' + str(self.wp.documents["closing-pattern"]["id"]),
                      self.wp.documents["tool-care"]["content"]["raw"])
        writes = len(self.wp.writes)
        snapshot = self.receipt.read_bytes()
        self.writer("verify").run()
        self.writer().run()
        self.assertEqual(len(self.wp.writes), writes)
        self.assertEqual(self.receipt.read_bytes(), snapshot)

    def test_retries_recover_lost_responses_without_duplicate_objects(self):
        for stage in ("document", "table", "save"):
            self.wp.lose_response = stage
            with self.assertRaises(TimeoutError):
                self.writer().run()
        self.writer().run()
        self.assertEqual(sum(kind == "add_document" for kind, _ in self.wp.writes), 10)
        self.assertEqual(sum(kind == "add_table" for kind, _ in self.wp.writes), 9)
        self.assertEqual(sum(kind == "save_document" for kind, _ in self.wp.writes), 10)
        self.writer("verify").run()

    def test_unowned_slug_or_table_reference_is_a_conflict(self):
        doc = self.compiled["documents"][0]
        self.wp.add_document(doc, seed.marker(self.compiled, doc))
        with self.assertRaisesRegex(seed.Failure, "no creation intent"):
            self.writer().run()
        self.wp.documents.clear()
        self.wp.add_table(copy.deepcopy(self.compiled["tables"][0]["payload"]))
        with self.assertRaisesRegex(seed.Failure, "no creation intent"):
            self.writer().run()
        self.assertFalse(self.receipt.exists())

    def test_existing_document_or_table_drift_is_not_overwritten(self):
        self.writer().run()
        writes = len(self.wp.writes)
        table = self.wp.tables[70]
        table["cells"][0]["content"] = "Changed"
        with self.assertRaisesRegex(seed.Failure, "Value changed"):
            self.writer().run()
        table["cells"][0]["content"] = "Kit"
        self.wp.documents["tool-care"]["author"] = 7
        with self.assertRaisesRegex(seed.Failure, "another account"):
            self.writer().run()
        self.assertEqual(len(self.wp.writes), writes)

    def test_document_block_relationship_changes_abort_even_for_owner(self):
        self.writer().run()
        raw = self.wp.documents["tool-care"]["content"]["raw"]
        self.wp.documents["tool-care"]["content"]["raw"] = raw.replace('"ref":', '"bad_ref":')
        with self.assertRaisesRegex(seed.Failure, "block relationship"):
            self.writer("verify").run()

    def test_receipt_is_bound_to_site_and_one_mutating_process(self):
        self.writer().run()
        with self.assertRaisesRegex(seed.Failure, "different data, site or fixture operator"):
            seed.Writer(self.compiled, self.wp, self.receipt, "different-site", "apply")
        with seed.locked(self.receipt, True):
            with self.assertRaisesRegex(seed.Failure, "owns the receipt lock"):
                with seed.locked(self.receipt, True):
                    self.fail("A second writer acquired the same lock")
        self.assertFalse(self.receipt.with_name("run.json.lock").exists())


if __name__ == "__main__":
    unittest.main()
