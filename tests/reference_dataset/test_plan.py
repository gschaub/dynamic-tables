"""Offline checks for the catalog, seed payload compiler and read-back assertions."""

import copy
import json
from pathlib import Path
import unittest

import plan


class ReferencePlanTest(unittest.TestCase):
    def setUp(self):
        self.catalog = json.loads(Path(__file__).with_name("catalog-v1.json").read_text(encoding="utf-8"))

    def bindings(self, compiled, base):
        # Reserved domain. These are test double bindings, never seed identities.
        return {
            doc["key"]: {"id": base + number, "permalink": f"https://fixtures.invalid/{doc['key']}/"}
            for number, doc in enumerate(compiled["documents"], 1)
        }

    def test_catalog_profiles(self):
        full = plan.compile_plan(self.catalog, "regression")
        demo = plan.compile_plan(self.catalog, "demo")
        self.assertEqual((len(full["documents"]), len(full["tables"])), (10, 9))
        self.assertEqual((len(demo["documents"]), len(demo["tables"])), (7, 8))
        self.assertNotIn("minimum", demo["expected"]["shapes"])
        self.assertEqual(plan.compile_plan(self.catalog, "regression"), full)

    def test_payloads_use_runtime_ids_and_safe_anchors(self):
        compiled = plan.compile_plan(self.catalog, "regression")
        first = plan.bind_table_payloads(compiled, self.bindings(compiled, 1))
        second = plan.bind_table_payloads(compiled, self.bindings(compiled, 100))
        self.assertNotEqual(first["stock"]["header"]["post_id"], second["stock"]["header"]["post_id"])
        self.assertEqual(first["stock"]["header"]["block_table_ref"], second["stock"]["header"]["block_table_ref"])
        self.assertRegex(first["stock"]["header"]["block_table_ref"], r"^[0-9a-f]{15}$")
        self.assertNotIn("$ref", json.dumps(first))
        session_cells = first["sessions"]["cells"]
        link = next(cell for cell in session_cells if "Read booking instructions</a>" in cell["content"])
        self.assertIn('rel="noopener noreferrer"', link["content"])
        self.assertIn('href="https://fixtures.invalid/loan-handbook/"', link["content"])
        self.assertTrue(any("canonical" in cell["attributes"]["value"] and
                            cell["attributes"]["value"]["canonical"].get("postType") == "page"
                            for cell in session_cells))

    def test_coordinate_refs_survive_reordering(self):
        source = self.catalog["tables"][0]
        docs = plan.by_key(self.catalog["documents"])
        first = plan.compile_table("scope", source, docs)
        changed = copy.deepcopy(source)
        changed["rows"].reverse()
        changed["columns"].reverse()
        for row in changed["rows"]:
            row["values"].reverse()
        second = plan.compile_table("scope", changed, docs)
        self.assertEqual(first["row_refs"], second["row_refs"])
        self.assertEqual(first["column_refs"], second["column_refs"])
        self.assertNotEqual(first["payload"]["rows"], second["payload"]["rows"])

    def test_rejects_incorrect_data_and_mistyped_bindings(self):
        compiled = plan.compile_plan(self.catalog, "regression")
        bound = self.bindings(compiled, 20)
        bound["loan-handbook"]["id"] = bound["tool-care"]["id"]
        with self.assertRaisesRegex(ValueError, "same WordPress object"):
            plan.bind_table_payloads(compiled, bound)
        self.catalog["tables"][0]["rows"][0]["values"].pop()
        with self.assertRaisesRegex(ValueError, "Wrong cell count"):
            plan.compile_plan(self.catalog, "regression")

    def test_persisted_values_and_references_detect_drift(self):
        compiled = plan.compile_plan(self.catalog, "regression")
        payload = plan.bind_table_payloads(compiled, self.bindings(compiled, 20))["stock"]
        response = copy.deepcopy(payload)
        response["id"] = 400
        response["cells"].reverse()
        plan.assert_table_readback(payload, response)
        response["cells"][0]["content"] = "Unplanned replacement"
        with self.assertRaisesRegex(ValueError, "Value changed"):
            plan.assert_table_readback(payload, response)
        response["cells"].append(response["cells"][0])
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            plan.assert_table_readback(payload, response)


if __name__ == "__main__":
    unittest.main()
