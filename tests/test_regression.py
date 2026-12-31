"""Regression checks for application result acceptance."""

import copy
import unittest

import regression as runner


class ReportAcceptance(unittest.TestCase):
    def setUp(self):
        ids = runner.select("full", [])
        names = runner.SUITES["browser"]
        self.browser = {
            "scope": "regression", "mode": "regression", "dataset": runner.CONTRACT["fixture"],
            "profile": "regression",
            "checks": [{"name": names[test_id], "result": "passed"} for test_id in runner.BROWSER_IDS
                       if test_id.startswith("browser.")],
            "integrity": {
                "version": 1, "cells_checked": 1, "tables_checked": 1, "formats": ["general"],
                "discrepancies": [],
                "phases": [{"name": names[test_id], "result": "passed"} for test_id in runner.BROWSER_IDS
                           if test_id.startswith("integrity.")],
                "negative_discrepancies": [
                    {"table_id": 1, "row_ref": 1, "column_ref": 1, "table": "typed-save-matrix",
                     "path": path, "reason": "missing"} for path in runner.CONTRACT["negative_paths"]
                ],
                "structural_write": {"rows_sent": 1, "cells_sent": 1, "comparison_discrepancies": 0},
            },
        }
        self.report = {
            "schema": runner.CONTRACT["version"], "scope": {"mode": "full", "requested": [], "ids": ids},
            "executions": [{"ids": [test_id], "exit_code": 0, "results": ["passed"]}
                           for test_id in ids if test_id not in runner.BROWSER_IDS]
            + [{"ids": list(runner.BROWSER_IDS), "exit_code": 0, "browser": self.browser}],
        }

    def test_only_complete_result_passes(self):
        runner.validate(self.report, release=True)
        variations = {
            "missing": lambda items: items.pop(0),
            "duplicate": lambda items: items.append(items[0]),
            "skipped": lambda items: items[0].update(results=["skipped"]),
            "exit mismatch": lambda items: items[0].update(exit_code=1),
        }
        for name, mutate in variations.items():
            with self.subTest(name=name), self.assertRaises(runner.Rejected):
                report = copy.deepcopy(self.report)
                mutate(report["executions"])
                runner.validate(report, release=True)

    def test_browser_evidence_is_required(self):
        for key in ("phases", "negative_discrepancies"):
            with self.subTest(key=key), self.assertRaises(runner.Rejected):
                original = self.browser["integrity"][key].pop()
                try:
                    runner.validate(self.report, release=True)
                finally:
                    self.browser["integrity"][key].append(original)
        self.browser["integrity"]["discrepancies"] = [{"path": "unexpected"}]
        with self.assertRaises(runner.Rejected):
            runner.validate(self.report, release=True)

    def test_named_and_invalid_selections(self):
        self.assertEqual(runner.select("test", ["browser.public.stock"]), ["browser.public.stock"])
        self.assertEqual(runner.select("test", ["integrity.before-cleanup"]), list(runner.BROWSER_IDS))
        with self.assertRaises(runner.Rejected):
            runner.select("test", ["missing"])
        with self.assertRaises(runner.Rejected):
            runner.select("suites", ["php", "php"])
        self.report["scope"] = {"mode": "test", "requested": ["php.collection.empty"],
                                "ids": ["php.collection.empty"]}
        self.report["executions"] = self.report["executions"][:1]
        runner.validate(self.report)
        with self.assertRaises(runner.Rejected):
            runner.validate(self.report, release=True)
