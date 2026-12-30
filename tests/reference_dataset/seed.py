"""Preview, apply or verify a Northbank fixture plan through WordPress REST."""

import argparse
from contextlib import contextmanager
from html import escape
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.parse import urlsplit

import plan

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from live_collection import Failure, Site, expect, origin, require


TABLE_STATUSES = ["saved", "new", "loaded", "unknown", "deleted", "orphan", "corrupted"]
POST_STATUSES = ["publish", "draft", "pending", "private", "future", "trash"]
MAX_ROWS = 100
ROLE = json.loads(Path(__file__).with_name("operator-role.json").read_text(encoding="utf-8"))
SEED_CAPS = set(ROLE["writer"])
FIXTURE_CAPS = SEED_CAPS | set(ROLE["browser_cleanup"])


def raw(record, field):
    return record[field]["raw"]


def sync_mode(record):
    if "wp_pattern_sync_status" in record:
        value = record["wp_pattern_sync_status"]
    else:
        require("wp_pattern_sync_status" in record.get("meta", {}), "Pattern sync status is unavailable")
        value = record["meta"]["wp_pattern_sync_status"]
    require(value in ("", "full", "unsynced"), "Unexpected or partially synced pattern")
    return "unsynced" if value == "unsynced" else "synced"


def marker(compiled, doc):
    return f"<!-- dtbk-fixture {compiled['dataset']} {compiled['profile']} {doc['key']} -->"


def block_comment(name, attributes):
    if name.startswith("core/"):
        name = name[5:]
    # WordPress block comments cannot contain HTML- or comment-breaking sequences.
    text = json.dumps(attributes, ensure_ascii=True, separators=(",", ":"))
    text = text.replace("--", r"\u002d\u002d").replace("<", r"\u003c").replace(">", r"\u003e")
    return f"<!-- wp:{name} {text} /-->"


def document_content(compiled, doc, documents, tables, specs):
    # A pattern with a freeform comment becomes multi-block in Gutenberg. Keep the
    # recovery marker in its excerpt so Core can mark this single inserted block.
    parts = [] if doc["type"] == "wp_block" else [marker(compiled, doc)]
    if doc["body"]:
        parts.append(f"<!-- wp:paragraph -->\n<p>{escape(doc['body'], quote=False)}</p>\n<!-- /wp:paragraph -->")
    for block in doc["blocks"]:
        if "table" in block:
            key = block["table"]
            parts.append(block_comment(plan.BLOCK_NAME, {
                "table_id": tables[key]["id"],
                "block_table_ref": specs[key]["payload"]["header"]["block_table_ref"],
                "original_post_type": doc["type"],
                "original_post_id": documents[doc["key"]]["id"],
            }))
        else:
            parts.append(block_comment(block["name"], {"ref": plan.resolve(block["ref"], documents)}))
    return "\n\n".join(parts)


def same_content(first, second):
    return first.replace("\r\n", "\n").strip() == second.replace("\r\n", "\n").strip()


def check_table(key, payload, record):
    try:
        plan.assert_table_readback(payload, record)
    except ValueError as error:
        raise Failure(f"Fixture table {key}: {error}") from None


def read_credentials(path):
    if path == "-":
        return json.load(sys.stdin)
    return json.loads(Path(path).read_text(encoding="utf-8"))


def authorized_site(args, secret):
    scope = "automated-test" if args.profile == "regression" else "demonstration"
    require(secret["site"] == args.site and secret["purpose"] == scope and secret["profile"] == args.profile,
            "Fixture credential scope does not match the requested site and profile")
    site = Site(secret["url"])
    require(urlsplit(site.url).scheme == "https" or args.allow_http,
            "HTTP requires an explicit isolated-network override")
    site.login(secret["username"], secret["password"])
    return site


class WordPress:
    def __init__(self, site):
        self.site = site
        self.url = site.url
        account = expect(site.rest("/wp/v2/users/me", query={"context": "edit"}), 200, "Identify fixture operator")
        self.actor = account["id"]
        plan.positive_id(self.actor)
        capabilities = {name for name, enabled in account.get("capabilities", {}).items() if enabled}
        require(account.get("roles") == [ROLE["role"]] and SEED_CAPS <= capabilities and
                capabilities <= FIXTURE_CAPS | {ROLE["role"], "exist", "level_0"},
                "Use the dedicated fixture role with only the reviewed capabilities")

    def find(self, doc):
        slug = doc["create_draft"]["slug"]
        records = expect(self.site.rest(doc["route"], query={
            "context": "edit", "slug[]": [slug, f"{slug}__trashed"], "status[]": POST_STATUSES,
            "per_page": MAX_ROWS,
        }), 200, "Discover fixture slug")
        require(isinstance(records, list) and len(records) <= 1, f"Ambiguous WordPress slug for {doc['key']}")
        return records[0] if records else None

    def inventory(self):
        records = expect(self.site.rest(plan.TABLE_ROUTE, query={
            "context": "edit", "status[]": TABLE_STATUSES, "per_page": MAX_ROWS,
        }), 200, "Read table inventory")
        require(isinstance(records, list) and len(records) < MAX_ROWS,
                "Table inventory is too large to verify fixture refs safely")
        return records

    def table(self, table_id):
        return expect(self.site.rest(f"{plan.TABLE_ROUTE}/{table_id}", query={"context": "edit"}),
                      200, "Read fixture table")

    def add_document(self, doc, content):
        payload = {**doc["create_draft"], "content": content}
        if doc.get("sync") == "unsynced":
            payload["meta"] = {"wp_pattern_sync_status": "unsynced"}
        return expect(self.site.rest(doc["route"], method="POST", payload=payload), 201, "Create fixture draft")

    def add_table(self, payload):
        return expect(self.site.rest(plan.TABLE_ROUTE, method="POST", payload=payload), 201, "Create fixture table")

    def save_document(self, doc, record, content):
        route = f"{doc['route']}/{record['id']}"
        return expect(self.site.rest(route, method="POST", payload={"content": content, "status": doc["status"]}),
                      200, "Link fixture blocks and set visibility")


@contextmanager
def locked(receipt, applying):
    if not applying:
        yield
        return
    lock = receipt.with_name(receipt.name + ".lock")
    flags = os.O_CREAT | os.O_EXCL | os.O_WRONLY
    try:
        descriptor = os.open(lock, flags, 0o600)
    except FileExistsError:
        raise Failure("A fixture writer owns the receipt lock. Inspect stale locks before removal.") from None
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(f"{os.getpid()}\n")
        yield
    finally:
        lock.unlink()


def atomic_json(path, data):
    descriptor, name = tempfile.mkstemp(dir=path.parent, prefix=".fixture-receipt-")
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8", newline="\n") as handle:
            json.dump(data, handle, indent=2)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


class Writer:
    def __init__(self, compiled, wp, receipt, site_key, action):
        self.compiled = compiled
        self.wp = wp
        self.receipt = receipt
        self.action = action
        self.applying = action == "apply"
        self.identity = {"dataset": compiled["dataset"], "profile": compiled["profile"],
                         "catalog_sha256": compiled["catalog_sha256"], "site": site_key,
                         "url": wp.url, "actor": wp.actor}
        self.had_receipt = receipt.exists()
        self.state = json.loads(receipt.read_text(encoding="utf-8")) if self.had_receipt else {
            "identity": self.identity, "documents": {}, "tables": {}, "complete": False,
        }
        require(self.state["identity"] == self.identity, "Receipt belongs to different data, site or fixture operator")
        self.specs = plan.by_key(compiled["tables"])

    def remember(self, category, key, entry):
        if self.state[category].get(key) != entry:
            self.state[category][key] = entry
            atomic_json(self.receipt, self.state)

    def document_identity(self, doc, record):
        key = doc["key"]
        require(record["slug"] == doc["create_draft"]["slug"] and record["type"] == doc["type"],
                f"Unexpected WP slug or type: {key}")
        require(record.get("author") == self.wp.actor, f"Fixture document owned by another account: {key}")
        require(raw(record, "title") == doc["create_draft"]["title"], f"Fixture title changed: {key}")
        if "excerpt" in doc["create_draft"]:
            require(same_content(raw(record, "excerpt"), doc["create_draft"]["excerpt"]), f"Fixture excerpt changed: {key}")
        if doc["sync"]:
            require(sync_mode(record) == doc["sync"], f"Pattern sync mode changed: {key}")
        plan.positive_id(record["id"])

    def find_documents(self):
        result = {}
        for doc in self.compiled["documents"]:
            key = doc["key"]
            record = self.wp.find(doc)
            reserved = self.state["documents"].get(key)
            if record is None:
                require(not reserved or not reserved.get("id"), f"Recorded fixture document is missing: {key}")
            else:
                require(reserved is not None, f"Existing document has no creation intent in this receipt: {key}")
                self.document_identity(doc, record)
                require(not reserved.get("id") or reserved["id"] == record["id"], f"Document ID changed: {key}")
                if doc["type"] != "wp_block":
                    require(raw(record, "content").strip().startswith(marker(self.compiled, doc)),
                            f"Fixture ownership marker changed: {key}")
                if not reserved.get("id"):
                    require(record["status"] == "draft" and
                            same_content(raw(record, "content"), marker(self.compiled, doc)),
                            f"Uncertain draft creation cannot be adopted: {key}")
            result[key] = record
        return result

    def find_tables(self):
        refs = {item["payload"]["header"]["block_table_ref"]: item["key"] for item in self.specs.values()}
        result = {}
        for item in self.wp.inventory():
            key = refs.get(item["header"]["block_table_ref"])
            if key is not None:
                require(key not in result, f"Duplicate Dynamic Tables reference: {key}")
                reserved = self.state["tables"].get(key)
                require(reserved is not None, f"Existing table has no creation intent in this receipt: {key}")
                require(not reserved.get("id") or reserved["id"] == item["id"], f"Table ID changed: {key}")
                result[key] = self.wp.table(item["id"])
        for key, reserved in self.state["tables"].items():
            require(not reserved.get("id") or key in result, f"Recorded table is missing or inaccessible: {key}")
        return result

    def doc_bindings(self, documents):
        return plan.document_bindings(self.compiled, documents, self.wp.url)

    def validate_documents(self, documents, tables, bindings):
        for doc in self.compiled["documents"]:
            key = doc["key"]
            record = documents[key]
            if record is None:
                continue
            if same_content(raw(record, "content"), marker(self.compiled, doc)) and record["status"] == "draft":
                require(not self.state["complete"], f"Completed fixture reverted to its draft: {key}")
                continue
            for block in doc["blocks"]:
                if "table" in block:
                    require(block["table"] in tables, f"Saved document references an unavailable fixture table: {key}")
            expected = document_content(self.compiled, doc, bindings, tables, self.specs)
            require(same_content(raw(record, "content"), expected) and record["status"] == doc["status"],
                    f"Existing fixture block relationship, content or status changed: {key}")

    def record_document(self, doc, record):
        self.document_identity(doc, record)
        info = {"id": record["id"], "type": doc["type"], "slug": record["slug"]}
        if record["status"] == "publish" and doc["type"] != "wp_block":
            link = record["link"]
            require(origin(link) == origin(self.wp.url) and not urlsplit(link).username,
                    f"Fixture link is outside the authorized site: {doc['key']}")
            info["link"] = link
        self.remember("documents", doc["key"], info)

    def run(self):
        docs = self.find_documents()
        tables = self.find_tables()
        if all(item is not None for item in docs.values()):
            bindings = self.doc_bindings(docs)
            payloads = plan.bind_table_payloads(self.compiled, bindings)
            for key, record in tables.items():
                check_table(key, payloads[key], record)
            self.validate_documents(docs, tables, bindings)
        else:
            require(not tables and not any(
                record and not same_content(raw(record, "content"), marker(self.compiled, doc))
                for doc in self.compiled["documents"] for record in [docs[doc["key"]]]
            ), "Existing table or linked content has missing document bindings")
        if not self.applying:
            if self.action == "verify":
                require(self.state["complete"] and all(item is not None for item in docs.values()) and
                        len(tables) == len(self.specs), "Fixture receipt or site is incomplete")
                self.verify_complete(docs, tables, self.doc_bindings(docs))
            return {"documents_present": sum(item is not None for item in docs.values()),
                    "documents_planned": len(docs), "tables_present": len(tables), "tables_planned": len(self.specs)}

        for doc in self.compiled["documents"]:
            key = doc["key"]
            if docs[key] is None:
                self.remember("documents", key, {"intent": True})
                docs[key] = self.wp.add_document(doc, marker(self.compiled, doc))
                require(same_content(raw(docs[key], "content"), marker(self.compiled, doc)) and
                        docs[key]["status"] == "draft", f"WordPress did not create an exact fixture draft: {key}")
            self.record_document(doc, docs[key])

        bindings = self.doc_bindings(docs)
        payloads = plan.bind_table_payloads(self.compiled, bindings)
        for key, payload in payloads.items():
            if key not in tables:
                self.remember("tables", key, {"intent": True})
                created = self.wp.add_table(payload)
                tables[key] = self.wp.table(plan.positive_id(created["id"]))
            table = tables[key]
            check_table(key, payload, table)
            self.remember("tables", key, {"id": table["id"], "owner": self.specs[key]["owner"],
                                         "block_ref": payload["header"]["block_table_ref"]})
        self.validate_documents(docs, tables, bindings)
        for doc in sorted(self.compiled["documents"], key=lambda item: item["type"] != "wp_block"):
            key = doc["key"]
            expected = document_content(self.compiled, doc, bindings, tables, self.specs)
            if not same_content(raw(docs[key], "content"), expected) or docs[key]["status"] != doc["status"]:
                docs[key] = self.wp.save_document(doc, docs[key], expected)
            self.record_document(doc, docs[key])
        reread = self.find_documents()
        final_tables = self.find_tables()
        self.verify_complete(reread, final_tables, bindings)
        if not self.state["complete"]:
            self.state["complete"] = True
            atomic_json(self.receipt, self.state)
        return {"documents_verified": len(reread), "tables_verified": len(final_tables)}

    def verify_complete(self, docs, tables, bindings):
        require(all(item is not None for item in docs.values()), "Missing fixture document")
        payloads = plan.bind_table_payloads(self.compiled, bindings)
        require(set(payloads) == set(tables), "Missing fixture table")
        for key, payload in payloads.items():
            check_table(key, payload, tables[key])
        for doc in self.compiled["documents"]:
            key = doc["key"]
            expected = document_content(self.compiled, doc, bindings, tables, self.specs)
            require(same_content(raw(docs[key], "content"), expected) and docs[key]["status"] == doc["status"],
                    f"Fixture did not persist the intended blocks and status: {key}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("preview", "apply", "verify"))
    parser.add_argument("--profile", choices=("demo", "regression"), required=True)
    parser.add_argument("--site", required=True, help="Approved deployment identity, also present in credentials")
    parser.add_argument("--credentials", required=True, help="Protected JSON path or - for stdin")
    parser.add_argument("--receipt", type=Path, required=True, help="Private local journal outside the checkout")
    parser.add_argument("--allow-http", action="store_true", help="Only for an approved isolated LAN")
    parser.add_argument("--confirm", help="Repeat the approved site identity to allow apply")
    args = parser.parse_args()
    try:
        require(re.fullmatch(r"[a-z][a-z0-9-]*", args.site), "Invalid site identity")
        require(args.action != "apply" or args.confirm == args.site, "Apply requires --confirm SITE")
        app_root = Path(__file__).resolve().parents[2]
        require(args.receipt.is_absolute() and not args.receipt.resolve().is_relative_to(app_root),
                "Keep the absolute receipt path outside the checkout")
        if args.credentials != "-":
            require(not Path(args.credentials).resolve().is_relative_to(app_root),
                    "Keep fixture credentials outside the checkout")
        compiled = plan.compile_plan(json.loads(Path(__file__).with_name("catalog-v1.json").read_text(encoding="utf-8")),
                                     args.profile)
        with locked(args.receipt, args.action == "apply"):
            wp = WordPress(authorized_site(args, read_credentials(args.credentials)))
            result = Writer(compiled, wp, args.receipt, args.site, args.action).run()
        print(json.dumps(result))
    except (Failure, ValueError, KeyError, TypeError, OSError) as error:
        # Omit raw network responses, filesystem paths and secret JSON from console errors.
        message = str(error) if isinstance(error, Failure) else type(error).__name__
        parser.exit(1, f"Fixture operation refused: {message}\n")


if __name__ == "__main__":
    main()
