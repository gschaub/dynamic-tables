"""List, run and verify the Dynamic Tables application regression contract."""

import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import subprocess
import sys
import tempfile
import unittest
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "tests"
FIXTURE = TESTS / "reference_dataset"
BROWSER = FIXTURE / "browser"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


CONTRACT = read_json(TESTS / "contract-v1.json")
SUITES = {key: suite["tests"] for key, suite in CONTRACT["suites"].items()}
TEST_SUITES = {test_id: suite for suite, tests in SUITES.items() for test_id in tests}
BROWSER_IDS = tuple(SUITES["browser"])
PUBLIC_IDS = tuple(test_id for test_id in BROWSER_IDS if test_id.startswith("browser.public."))
PASS, FAIL = "passed", "failed"


class Rejected(ValueError):
    """The requested scope, prerequisites or results failed validation."""


def require(condition, message):
    if not condition:
        raise Rejected(message)


def select(mode, names):
    if mode == "full":
        return list(TEST_SUITES)
    if mode == "test":
        require(names[0] in TEST_SUITES, "Unknown test ID")
        return list(BROWSER_IDS) if names[0] in BROWSER_IDS and names[0] not in PUBLIC_IDS else names
    require(mode == "suites" and names and len(names) == len(set(names))
            and all(name in SUITES for name in names), "Choose distinct known suites")
    return [test_id for test_id, suite in TEST_SUITES.items() if suite in names]


def outside(value, *, output=False):
    path = Path(value)
    require(path.is_absolute(), "Use absolute paths for protected inputs and reports")
    if output:
        parent = path.parent.resolve(strict=True)
        require(parent.is_dir() and ROOT not in parent.parents and parent != ROOT,
                "Keep reports outside the checkout")
        path = parent / path.name
        require(not path.exists() and not path.is_symlink(), "Choose a new report path")
        return path
    path = path.resolve(strict=True)
    require(path.is_file() and ROOT not in path.parents, "Keep protected inputs outside the checkout")
    return path


def canonical_url(value, allow_http):
    url = urlsplit(value)
    require(url.scheme == "https" or (url.scheme == "http" and allow_http is True),
            "HTTP requires explicit allow_http approval for the disposable targets")
    require(url.hostname and not any((url.username, url.password, url.query, url.fragment)),
            "Use a canonical WordPress URL")
    port = url.port or (443 if url.scheme == "https" else 80)
    return url.scheme, url.hostname, port, url.path.rstrip("/")


def load_targets(value, ids):
    if not any(TEST_SUITES[test_id] in ("collection-rest", "browser") for test_id in ids):
        return {}
    require(value, "Supply --targets with approved disposable target configuration")
    targets = read_json(outside(value))
    allow_http = targets.get("allow_http", False)
    blank_url = northbank_url = None
    if "rest.collection.lifecycle" in ids:
        blank = targets["collection"]
        blank_url = canonical_url(blank["url"], allow_http)
        blank["credentials"] = str(outside(blank["credentials"]))
    if any(test_id in BROWSER_IDS for test_id in ids):
        northbank = targets["northbank"]
        northbank["receipt"] = str(outside(northbank["receipt"]))
        receipt = read_json(Path(northbank["receipt"]))
        identity = receipt["identity"]
        require(receipt["complete"] is True and identity["dataset"] == CONTRACT["fixture"]
                and identity["profile"] == "regression" and identity["site"] == northbank["site"],
                "Use a complete receipt for the selected Northbank regression target")
        northbank_url = canonical_url(identity["url"], allow_http)
        if any(test_id in BROWSER_IDS and test_id not in PUBLIC_IDS for test_id in ids):
            identities = []
            for key in ("fixture_credentials", "author_credentials"):
                path = outside(northbank[key])
                credential = read_json(path)
                require(credential["site"] == northbank["site"] and credential["purpose"] == "automated-test"
                        and credential["url"] == identity["url"],
                        "Browser credential metadata must match the Northbank receipt")
                identities.append(credential["username"])
                northbank[key] = str(path)
            require(len(set(identities)) == 2, "Use distinct browser test identities")
    require(blank_url is None or northbank_url is None or blank_url != northbank_url,
            "Use separate blank and seeded WordPress targets")
    return targets


def command(args, *, cwd=ROOT, env=None, capture=False):
    return subprocess.run(args, cwd=cwd, env=env, check=False, text=True, encoding="utf-8",
                          errors="replace", stdout=subprocess.PIPE if capture else None)


def version(args):
    try:
        result = command(args, capture=True)
        return result.stdout.splitlines()[0] if result.returncode == 0 and result.stdout else None
    except OSError:
        return None


def provenance(args):
    npm = "npm.cmd" if os.name == "nt" else "npm"
    playwright = BROWSER / "node_modules/playwright/package.json"
    revision = version(["git", "rev-parse", "HEAD"])
    state = None
    if revision:
        status = command(["git", "status", "--porcelain"], capture=True)
        if status.returncode == 0:
            state = "dirty" if status.stdout else "clean"
    return {
        "app_revision": revision,
        "source_state": state,
        "suite_revision": version(["git", "log", "-1", "--format=%H", "--", "tests"]),
        "tools": {
            "python": platform.python_version(),
            "php": version([args.php, *args.php_option, "--version"]),
            "node": version(["node", "--version"]),
            "npm": version([npm, "--version"]),
            "playwright": read_json(playwright)["version"] if playwright.is_file() else None,
        },
    }


def native_test(test_id, args, targets):
    suite = TEST_SUITES[test_id]
    native = SUITES[suite][test_id]
    if suite == "fixtures":
        sys.path.insert(0, str(FIXTURE))
        try:
            tests = unittest.defaultTestLoader.loadTestsFromName(native)
            result = unittest.TextTestRunner(verbosity=2).run(tests)
        finally:
            sys.path.pop(0)
        count_ok = result.testsRun == 1 and not result.skipped and not result.expectedFailures
        return int(not result.wasSuccessful()), [PASS if result.wasSuccessful() else FAIL] if count_ok else []
    if suite == "php":
        script, label = native
        argv = [args.php, *args.php_option, str(TESTS / (script + ".php"))]
        process = command(argv + ([label] if script == "collection" else []), capture=True)
        passed = [line for line in process.stdout.splitlines() if line.startswith("PASS ")]
        confirmed = passed == ["PASS " + label]
    elif suite == "node":
        script, label = native
        env = {**os.environ, "DTBK_BROWSER_DOM": "1", "DTBK_BROWSER_CHANNEL": args.channel or "",
               "DTBK_BROWSER_HEADED": str(int(args.headed))}
        process = command(["node", "--test", "--test-reporter=tap",
                           "--test-name-pattern=^" + re.escape(label) + "$", script + ".test.cjs"],
                          cwd=BROWSER, env=env, capture=True)
        passed = re.findall(r"^ok \d+ - (.+)$", process.stdout, re.MULTILINE)
        confirmed = passed.count(label) == 1
    else:
        target = targets["collection"]
        process = command([sys.executable, "-B", str(TESTS / "live_collection.py"),
                           "--site-url", target["url"], "--credentials", target["credentials"]], capture=True)
        passed = [line[5:].rsplit(" (", 1)[0] for line in process.stdout.splitlines()
                  if line.startswith("PASS ")]
        confirmed = passed == native
    if process.stdout:
        print(process.stdout, end="", flush=True)
    return process.returncode, [PASS] if confirmed else ([FAIL] if process.returncode else [])


def browser_results(raw, ids):
    regression = tuple(ids) == BROWSER_IDS
    labels = SUITES["browser"]
    scope = "regression" if regression else [labels[test_id] for test_id in ids]
    require(raw["scope"] == scope and raw["mode"] == ("regression" if regression else "frontend")
            and raw["dataset"] == CONTRACT["fixture"] and raw["profile"] == "regression",
            "Unexpected browser scope")
    checks = [test_id for test_id in ids if test_id.startswith("browser.")]
    phases = [test_id for test_id in ids if test_id.startswith("integrity.")]
    integrity = raw.get("integrity")
    results = {}
    for expected, rows in ((checks, raw["checks"]), (phases, integrity["phases"] if regression else [])):
        require([row["name"] for row in rows] == [labels[test_id] for test_id in expected],
                "Missing, duplicate or unexpected browser checks or integrity phases")
        require(all(row["result"] in (PASS, FAIL) for row in rows), "Invalid browser result status")
        results.update((test_id, row["result"]) for test_id, row in zip(expected, rows))
    if regression and all(status == PASS for status in results.values()):
        require(integrity["version"] == 1 and integrity["discrepancies"] == []
                and integrity["cells_checked"] > 0 and integrity["tables_checked"] > 0
                and integrity["formats"], "Missing or failed persisted-cell integrity evidence")
        negative = integrity["negative_discrepancies"]
        require(Counter(row["path"] for row in negative) == Counter(CONTRACT["negative_paths"])
                and all(row["reason"] == "missing" and row["table"] == "typed-save-matrix"
                        for row in negative)
                and len({(row["table_id"], row["row_ref"], row["column_ref"]) for row in negative}) == 1,
                "Deliberate corruption was not detected at the expected cell and paths")
        structural = integrity["structural_write"]
        require(structural["rows_sent"] > 0 and structural["cells_sent"] > 0
                and structural["comparison_discrepancies"] == 0, "Missing or inconsistent structural save")
    return results


def run_browser(ids, args, targets, output):
    target = targets["northbank"]
    regression = tuple(ids) == BROWSER_IDS
    mode = "regression" if regression else "frontend"
    argv = ["node", str(BROWSER / "run.cjs"), "--mode", mode, "--site", target["site"],
            "--receipt", target["receipt"], "--report", str(output), "--python", sys.executable]
    if regression:
        argv += ["--confirm", target["site"], "--fixture-credentials", target["fixture_credentials"],
                 "--author-credentials", target["author_credentials"]]
    else:
        for test_id in ids:
            argv += ["--check", SUITES["browser"][test_id]]
    if targets.get("allow_http") is True:
        argv.append("--allow-http")
    if args.channel:
        argv += ["--channel", args.channel]
    if args.headed:
        argv.append("--headed")
    process = command(argv)
    raw = read_json(output) if output.exists() else {}
    evidence = {key: raw[key] for key in ("mode", "scope", "site", "dataset", "profile", "checks",
                                        "integrity", "runtime", "scratch") if key in raw}
    evidence["receipt_sha256"] = hashlib.sha256(Path(target["receipt"]).read_bytes()).hexdigest()
    return {"ids": ids, "exit_code": process.returncode, "browser": evidence}


def validate(report, *, release=False):
    """Recompute completeness and success from the recorded scope and child results."""
    require(type(report["schema"]) is int and report["schema"] == CONTRACT["version"],
            "Unknown application result schema")
    scope = report["scope"]
    names = scope["requested"]
    mode = scope["mode"]
    require(isinstance(names, list) and (mode != "test" or len(names) == 1)
            and (mode != "full" or names == []), "Invalid requested scope")
    expected = select(mode, names)
    require(scope["ids"] == expected and (not release or mode == "full"),
            "Release verification requires the complete application scope" if release else "Invalid scope")
    results = []
    for execution in report["executions"]:
        ids = execution["ids"]
        require(ids and all(test_id in expected for test_id in ids), "Unexpected execution scope")
        if any(test_id in BROWSER_IDS for test_id in ids):
            require(ids == [test_id for test_id in expected if test_id in BROWSER_IDS],
                    "Shared browser and integrity steps must run together")
            statuses = browser_results(execution["browser"], ids).values()
        else:
            require(len(ids) == 1, "Unexpected native test execution scope")
            statuses = execution["results"]
        require(len(statuses) == len(ids) and all(status in (PASS, FAIL) for status in statuses),
                "Missing, duplicate, skipped or invalid test result")
        status = execution["exit_code"]
        require(type(status) is int and status == int(any(value != PASS for value in statuses)),
                "Process exit status and recorded results disagree")
        require(status == 0, "A required test failed")
        results.extend(ids)
    require(Counter(results) == Counter(expected), "Missing or duplicate required result")


def run(args, mode, names):
    ids = select(mode, names)
    output = outside(args.report, output=True)
    targets = load_targets(args.targets, ids)
    report = {"schema": CONTRACT["version"], "started": datetime.now(timezone.utc).isoformat(),
              "scope": {"mode": mode, "requested": names, "ids": ids}, "executions": [],
              **provenance(args)}
    with tempfile.TemporaryDirectory(prefix="dtbk-browser-", dir=output.parent) as temporary:
        for test_id in ids:
            if test_id in BROWSER_IDS:
                selected = [item for item in ids if item in BROWSER_IDS]
                if test_id != selected[0]:
                    continue
                job = selected
            else:
                job = [test_id]
            print("RUN " + ", ".join(job), flush=True)
            try:
                if test_id in BROWSER_IDS:
                    result = run_browser(job, args, targets, Path(temporary) / "browser.json")
                else:
                    code, statuses = native_test(test_id, args, targets)
                    result = {"ids": job, "exit_code": code, "results": statuses}
            except (OSError, ValueError, TypeError, KeyError) as error:
                result = {"ids": job, "exit_code": 2, "results": [], "error": type(error).__name__}
            report["executions"].append(result)
    report["finished"] = datetime.now(timezone.utc).isoformat()
    try:
        validate(report)
        report.update(result=PASS, exit_code=0)
    except (ValueError, KeyError, TypeError) as error:
        reason = str(error) if isinstance(error, Rejected) else "Missing or malformed execution evidence"
        report.update(result=FAIL, exit_code=1, reason=reason)
    with output.open("x", encoding="utf-8", newline="\n") as handle:
        json.dump(report, handle, indent=2)
        handle.write("\n")
    if report["exit_code"]:
        print("FAIL " + report["reason"], file=sys.stderr)
    return report["exit_code"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="List suites and stable IDs")
    verify = commands.add_parser("verify", help="Validate a full application report for release evidence")
    verify.add_argument("--report", required=True)
    runner = commands.add_parser("run", help="Run a named case, selected suites or the full regression")
    selection = runner.add_mutually_exclusive_group(required=True)
    selection.add_argument("--test")
    selection.add_argument("--suite", action="append")
    selection.add_argument("--full", action="store_true")
    runner.add_argument("--report", required=True)
    runner.add_argument("--targets", help="Absolute path to protected disposable target configuration")
    runner.add_argument("--php", default="php")
    runner.add_argument("--php-option", action="append", default=[], help="One PHP CLI argument; repeat as needed")
    runner.add_argument("--channel", choices=("chrome", "msedge", "chromium"))
    runner.add_argument("--headed", action="store_true", help="Show the Playwright browser")
    args = parser.parse_args()
    try:
        if args.command == "list":
            browser_group = CONTRACT["suites"]["browser"]["stateful_group"]
            for suite, tests in SUITES.items():
                print(suite, "-", CONTRACT["suites"][suite]["requires"])
                for test_id in tests:
                    group = f" (runs {browser_group} group)" if test_id in BROWSER_IDS and test_id not in PUBLIC_IDS else ""
                    print("  " + test_id + group)
            return 0
        if args.command == "verify":
            report = read_json(outside(args.report))
            validate(report, release=True)
            require(report["result"] == PASS and type(report["exit_code"]) is int and report["exit_code"] == 0,
                    "Application report status and results disagree")
            print("PASS full application result evidence")
            return 0
        if args.test is not None:
            return run(args, "test", [args.test])
        if args.suite is not None:
            return run(args, "suites", args.suite)
        return run(args, "full", [])
    except (OSError, ValueError, TypeError, KeyError, IndexError) as error:
        detail = str(error) if isinstance(error, Rejected) else type(error).__name__
        print("FAIL " + detail, file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
