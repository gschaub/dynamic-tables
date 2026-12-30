"""Compile the Dynamic Tables reference dataset without contacting WordPress."""

import argparse
import copy
from datetime import date, datetime, time
from decimal import Decimal, InvalidOperation
import hashlib
from html import escape
import json
from pathlib import Path
import re
import sys
from urllib.parse import urlencode, urljoin, urlsplit


FORMATS = {
    "general": {None},
    "number": {"number", "integer", "percent", "currency"},
    "date-time": {"date", "time", "datetime-local"},
    "checkbox": {"standard", "toggle", "icon", "freeform"},
    "link": {None},
    "post": {"link", "narrow", "wide"},
}
BLOCK_NAME = "dynamic-table-blocks/dynamic-table-blocks"
TABLE_ROUTE = "/dynamic-table-blocks/v1/tables"
ROUTES = {"post": "/wp/v2/posts", "page": "/wp/v2/pages", "wp_block": "/wp/v2/blocks"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def by_key(records):
    result = {}
    for record in records:
        key = record["key"]
        require(isinstance(key, str) and re.fullmatch(r"[a-z][a-z0-9-]*", key), f"Invalid fixture key: {key}")
        require(key not in result, f"Duplicate fixture key: {key}")
        result[key] = record
    return result


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def reference(scope, key):
    return (int(digest(f"{scope}/{key}")[:8], 16) % 2147483647) + 1


def resolve_ref(key, field):
    return {"$ref": key, "field": field}


def display_options(format_name):
    names = ("Title", "CoverImage", "Excerpt", "Author", "PublishDate", "ModifiedDate")
    defaults = {f"display{name}": {"display": False, "column": "none", "order": 0} for name in names}
    defaults["displayTitle"].update(display=True, order=1)
    if format_name in {"narrow", "wide"}:
        defaults["displayExcerpt"].update(display=True, order=2)
        defaults["displayAuthor"].update(display=True, order=3)
    if format_name == "wide":
        defaults["displayTitle"]["column"] = "left"
        defaults["displayExcerpt"]["column"] = "left"
        defaults["displayAuthor"].update(column="right", order=1)
    return {**defaults, "displayTitleInCover": False, "displayImageSize": "thumbnail",
            "wideColumnSplit": "equal", "linkLocation": "title"}


def column_type(column):
    kind, format_name = column["type"], column.get("format")
    require(kind in FORMATS and format_name in FORMATS[kind], f"Unsupported column format for {column['key']}")
    if kind in {"general", "link"}:
        return {"type": kind}
    defaults = {}
    if kind == "number":
        defaults = {"decimalPlaces": 2 if format_name == "currency" else 0,
                    "showCurrencySymbol": format_name == "currency", "thousandSeparator": True,
                    "redNegative": False, "bracketNegative": False, "updateColumnStyle": True}
    elif kind == "checkbox":
        defaults = {"hideIfEmpty": False, "defaultToChecked": False, "updateColumnStyle": True}
    elif kind == "post":
        defaults = display_options(format_name)
    return {"type": kind, "settings": {"format": format_name, "formatOptions": {
        **defaults, **column.get("options", {}),
    }}}


def encode_cell(column, value, documents):
    kind = column["type"]
    attributes = {"indexText": ""}
    if value is None:
        return "", attributes
    if kind == "general":
        if isinstance(value, dict):
            label = value["emphasis"]
            return f"<em>{escape(label)}</em>", {"indexText": label}
        return escape(value), {"indexText": value}
    if kind == "number":
        require(isinstance(value, str) and re.fullmatch(r"-?\d+(?:\.\d+)?", value), "Use a decimal string")
        return value, {"indexText": value}
    if kind == "date-time":
        format_name = column["format"]
        match = {"date": (r"\d{4}-\d{2}-\d{2}", date.fromisoformat),
                 "time": (r"\d{2}:\d{2}", time.fromisoformat),
                 "datetime-local": (r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", datetime.fromisoformat)}
        pattern, parse = match[format_name]
        require(isinstance(value, str) and re.fullmatch(pattern, value), f"Invalid {format_name} fixture")
        parse(value)
        return value, {"indexText": value}
    if kind == "checkbox":
        require(type(value) is bool, "Use true, false or null for checkbox values")
        serialized = "true" if value else "false"
        return serialized, {"indexText": serialized}

    key = value.get("document")
    new_tab = value.get("new_tab", False)
    require(type(new_tab) is bool, "Use a boolean for new_tab")
    if key is None:
        require(kind == "link", "Site Content requires a document key")
        return escape(value["label"]), {"canonical": {"label": value["label"], "url": ""},
                                        "options": {"newTab": new_tab}, "indexText": value["label"]}
    require(key in documents and documents[key]["type"] in {"post", "page"}, f"Invalid document reference: {key}")
    label = value.get("label", documents[key]["title"])
    permalink = resolve_ref(key, "permalink")
    attributes = {"indexText": label, "options": {"newTab": new_tab}}
    if kind == "link":
        attributes["canonical"] = {"label": label, "url": permalink}
    else:
        post_id = resolve_ref(key, "id")
        attributes["canonical"] = {"postId": post_id, "postType": documents[key]["type"]}
        attributes["refs"] = [{"postId": post_id}]
    return {"$anchor": permalink, "label": label, "new_tab": new_tab}, attributes


def compile_table(scope, table, documents):
    key, mode = table["key"], table["mode"]
    require(mode in {"table", "ul", "ol"}, f"Unknown render mode: {mode}")
    require(mode == "table" or not (table["header"] or table["interactive"]), f"List cannot use a table header or menu: {key}")
    require(1 <= len(table["title"]) <= 60, f"Table title exceeds the schema limit: {key}")
    columns = by_key(table["columns"])
    input_rows = by_key(table["rows"])
    if table["header"]:
        require("header" not in input_rows, f"Reserved row key in {key}")
        input_rows = {"header": {"values": [column["label"] for column in columns.values()]}, **input_rows}
    require(1 <= len(input_rows) <= 1000 and 1 <= len(columns) <= 50, f"Table exceeds editor limits: {key}")
    namespace = f"{scope}/{key}"
    row_refs = {row: reference(f"{namespace}/row", row) for row in input_rows}
    column_refs = {column: reference(f"{namespace}/column", column) for column in columns}
    require(len(set(row_refs.values())) == len(row_refs), f"Row reference collision in {key}")
    require(len(set(column_refs.values())) == len(column_refs), f"Column reference collision in {key}")

    rows, cells, column_records = [], [], []
    for column_id, (column_key, column) in enumerate(columns.items(), 1):
        require(1 <= len(column["label"]) <= 60, f"Column label exceeds the schema limit: {column_key}")
        attributes = {"columnWidthType": "Proportional", "minWidth": 2, "minWidthUnits": "ch",
                      "maxWidth": 1, "maxWidthUnits": "fr", "disableForTablet": False,
                      "disableForPhone": False, "isFixedLeftColumnGroup": False,
                      "horizontalAlignment": "none", **column.get("attributes", {}),
                      "columnDataType": column_type(column)}
        column_records.append({"column_id": column_id, "column_ref": column_refs[column_key],
                               "column_name": column["label"], "attributes": attributes, "classes": ""})
    for row_id, (row_key, row) in enumerate(input_rows.items(), 1):
        require(len(row["values"]) == len(columns), f"Wrong cell count: {key}/{row_key}")
        is_header = table["header"] and row_key == "header"
        rows.append({"row_id": row_id, "row_ref": row_refs[row_key], "classes": "",
                     "attributes": {"rowHeightType": "Auto", "isHeader": is_header, "verticalAlignment": "none"}})
        for column_id, (column, raw) in enumerate(zip(columns.values(), row["values"]), 1):
            content, value = encode_cell({"type": "general"} if is_header else column, raw, documents)
            cells.append({"row_id": row_id, "column_id": column_id, "content": content,
                          "attributes": {"border": False, "value": value}, "classes": ""})
    block_ref = digest(namespace)[:15]
    attrs = {
        "showGridLines": True, "gridLineWidth": 1, "bandedRows": False, "headerAlignment": "center",
        "headerRowSticky": False, "allowHorizontalScroll": True, "hideTitle": True, "titleTagElement": "p",
        **table.get("attributes", {}), "enableHeaderRow": table["header"],
        "frontEndOptions": {"renderMode": mode, "listItemStyleType": "", "allowFiltering": False,
                            "allowSortAndColumnMovement": table["interactive"], "allowEditing": False},
    }
    return {
        "key": key, "owner": table["owner"], "route": TABLE_ROUTE, "row_refs": row_refs, "column_refs": column_refs,
        "payload": {"id": 0, "header": {"post_id": resolve_ref(table["owner"], "id"), "block_table_ref": block_ref,
                    "table_type": "local", "status": "saved", "table_name": table["title"],
                    "table_administrative_description": table["title"], "attributes": attrs, "classes": ""},
                    "rows": rows, "columns": column_records, "cells": cells},
    }


def verify_expectations(catalog, tables, documents):
    expected = catalog["expected"]
    observed_shapes = {item["key"]: [len(item["payload"]["rows"]), len(item["payload"]["columns"])] for item in tables}
    require(expected["shapes"] == observed_shapes, "Fixture shapes changed")
    specs = by_key(catalog["tables"])
    sort = expected["sort"]
    sort_table = specs[sort["table"]]
    column_index = list(by_key(sort_table["columns"])).index(sort["column"])
    nonempty, empty = [], []
    for row in sort_table["rows"]:
        value = row["values"][column_index]
        (empty if value is None else nonempty).append((row["key"], value))
    for order, reverse in (("ascending", False), ("descending", True)):
        ranked = sorted(nonempty, key=lambda row: Decimal(row[1]), reverse=reverse) + empty
        require([row[0] for row in ranked] == sort[order], f"Sort expectation changed: {order}")
    for check in expected["numeric_render"]:
        table = specs[check["table"]]
        columns = by_key(table["columns"])
        rows = by_key(table["rows"])
        require(columns[check["column"]]["type"] == "number", "Numeric expectation names a non-numeric column")
        index = list(columns).index(check["column"])
        require(rows[check["row"]]["values"][index] == check["raw"], "Numeric expectation input changed")
    for key in expected["synced_hosts"]:
        require(any("synced" in block for block in documents[key]["blocks"]), f"Missing synced host: {key}")
    for key in expected["unsynced_hosts"]:
        require(documents[key].get("regression_only") and not documents[key]["blocks"],
                f"Unsynced scenario host should start empty: {key}")


def compile_plan(catalog, profile):
    require(profile in {"demo", "regression"}, "Unknown dataset profile")
    require(type(catalog["version"]) is int and catalog["version"] > 0, "Invalid dataset version")
    scope = f"{catalog['dataset']}-v{catalog['version']}"
    by_key([{"key": scope}])
    documents = by_key(catalog["documents"])
    specs = by_key(catalog["tables"])
    owners = {}
    for key, doc in documents.items():
        post_type = doc["type"]
        require(post_type in ROUTES, f"Invalid post type: {key}")
        require(post_type != "wp_block" or doc.get("sync") in {"synced", "unsynced"}, f"Missing pattern sync mode: {key}")
        for block in doc["blocks"]:
            if "table" in block:
                table_key = block["table"]
                require(table_key in specs and table_key not in owners, f"Missing or duplicate table owner: {table_key}")
                owners[table_key] = key
            else:
                pattern = documents.get(block["synced"], {})
                require(pattern.get("type") == "wp_block" and pattern.get("sync") == "synced",
                        f"Reference must target a synced pattern: {key}")
    require(owners == {key: table["owner"] for key, table in specs.items()}, "Table ownership is inconsistent")
    tables = [compile_table(scope, table, documents) for table in specs.values()]
    require(len({item["payload"]["header"]["block_table_ref"] for item in tables}) == len(tables),
            "Table reference collision")
    verify_expectations(catalog, tables, documents)
    selected = {key: doc for key, doc in documents.items() if profile == "regression" or not doc.get("regression_only")}
    content = []
    for key, doc in selected.items():
        draft = {"slug": f"dtbk-{scope}-{key}", "title": doc["title"], "status": "draft"}
        draft["excerpt"] = (
            f"dtbk-fixture {scope} {profile} {key}" if doc["type"] == "wp_block" else doc.get("body", "")
        )
        content.append({
            "key": key, "type": doc["type"], "route": ROUTES[doc["type"]], "sync": doc.get("sync"),
            "create_draft": draft, "status": "draft" if doc.get("regression_only") else "publish",
            "body": doc.get("body", ""), "blocks": [
                {"name": BLOCK_NAME, "table": block["table"]} if "table" in block
                else {"name": "core/block", "ref": resolve_ref(block["synced"], "id")}
                for block in doc["blocks"]
            ],
        })
    selected_tables = [item for item in tables if item["owner"] in selected]
    selected_keys = {item["key"] for item in selected_tables}
    expected = copy.deepcopy(catalog["expected"])
    expected["shapes"] = {key: shape for key, shape in expected["shapes"].items() if key in selected_keys}
    expected["unsynced_hosts"] = [key for key in expected["unsynced_hosts"] if key in selected]
    return {"dataset": scope, "profile": profile, "locale": catalog["locale"], "timezone": catalog["timezone"],
            "catalog_sha256": digest(json.dumps(catalog, sort_keys=True, separators=(",", ":"))),
            "documents": content, "tables": selected_tables, "expected": expected}


def positive_id(value):
    require(type(value) is int and value > 0, "Expected a positive WordPress-assigned ID")
    return value


def resolve(value, bindings):
    if isinstance(value, list):
        return [resolve(item, bindings) for item in value]
    if not isinstance(value, dict):
        return value
    if "$ref" in value:
        key, field = value["$ref"], value["field"]
        associated = bindings[key][field]
        if field == "id":
            return positive_id(associated)
        require(field == "permalink", f"Unsupported binding field: {field}")
        uri = urlsplit(associated)
        require(uri.scheme in {"http", "https"} and uri.hostname and not (uri.username or uri.password),
                f"Invalid permalink for {key}")
        return associated
    if "$anchor" in value:
        url = escape(resolve(value["$anchor"], bindings), quote=True)
        label = escape(value["label"])
        target = ' rel="noopener noreferrer" target="_blank"' if value["new_tab"] else ' target="_top"'
        return f'<a href="{url}"{target}>{label}</a>'
    return {key: resolve(item, bindings) for key, item in value.items()}


def bind_table_payloads(plan, bindings):
    """Resolve a site's already discovered document IDs and permalinks."""
    ids = [positive_id(bindings[doc["key"]]["id"]) for doc in plan["documents"]]
    require(len(ids) == len(set(ids)), "Multiple fixture documents resolved to the same WordPress object")
    return {table["key"]: resolve(table["payload"], bindings) for table in plan["tables"]}


def document_bindings(compiled, documents, base_url):
    bindings = {}
    for doc in compiled["documents"]:
        identifier = positive_id(documents[doc["key"]]["id"])
        query = urlencode({"page_id" if doc["type"] == "page" else "p": identifier})
        bindings[doc["key"]] = {"id": identifier, "permalink": urljoin(base_url, "?" + query)}
    return bindings


def receipt_expectations(compiled, receipt):
    """Bind the independent catalog using identity data only."""
    identity = receipt["identity"]
    require(receipt["complete"] and all(identity[key] == compiled[key]
            for key in ("dataset", "profile", "catalog_sha256")), "Wrong or incomplete fixture receipt")
    require(set(receipt["documents"]) == {doc["key"] for doc in compiled["documents"]},
            "Receipt document inventory changed")
    payloads = bind_table_payloads(compiled, document_bindings(compiled, receipt["documents"], identity["url"]))
    require(set(receipt["tables"]) == set(payloads), "Receipt table inventory changed")
    identifiers = set()
    for key, payload in payloads.items():
        entry = receipt["tables"][key]
        identifier = positive_id(entry["id"])
        require(identifier not in identifiers and entry["block_ref"] == payload["header"]["block_table_ref"],
                f"Invalid receipt table identity: {key}")
        identifiers.add(identifier)
        payload["id"] = identifier
    return payloads


def check_fields(expected, actual, path):
    if isinstance(expected, dict):
        if not expected and actual == []:
            # PHP represents an empty, decoded JSON object as an empty array.
            return
        require(isinstance(actual, dict), f"Expected an object: {path}")
        for name, value in expected.items():
            require(name in actual, f"Missing persisted field: {path}.{name}")
            check_fields(value, actual[name], f"{path}.{name}")
    elif isinstance(expected, list):
        require(isinstance(actual, list) and len(expected) == len(actual), f"List changed: {path}")
        for index, (one, other) in enumerate(zip(expected, actual)):
            check_fields(one, other, f"{path}[{index}]")
    else:
        id_fields = {"post_id", "postId", "row_id", "row_ref", "column_id", "column_ref"}
        if path.rsplit(".", 1)[-1] in id_fields and type(expected) is int:
            require(type(actual) in {int, str} and str(expected) == str(actual), f"ID changed: {path}")
        else:
            require(type(expected) is type(actual) and expected == actual, f"Value changed: {path}")


def assert_table_readback(payload, record):
    """Check the REST edit response against a bound fixture payload."""
    positive_id(record["id"])
    check_fields(payload["header"], record["header"], "header")
    for part, coordinates in (("rows", ("row_id",)), ("columns", ("column_id",)),
                              ("cells", ("row_id", "column_id"))):
        def index(items):
            result = {}
            for item in items:
                key = tuple(int(item[name]) for name in coordinates)
                require(key not in result, f"Duplicate persisted {part} coordinate: {key}")
                result[key] = item
            return result

        expected, actual = index(payload[part]), index(record[part])
        require(expected.keys() == actual.keys(), f"Persisted {part} coordinates changed")
        for key, expected_item in expected.items():
            check_fields(expected_item, actual[key], f"{part}{key}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, default=Path(__file__).with_name("catalog-v1.json"))
    parser.add_argument("--profile", choices=("demo", "regression"), default="regression")
    parser.add_argument("--summary", action="store_true", help="Validate and print counts without emitting payloads")
    parser.add_argument("--receipt", type=Path, help="Emit catalog expectations bound to a complete fixture receipt")
    args = parser.parse_args()
    try:
        catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
        plan = compile_plan(catalog, args.profile)
        if args.receipt:
            print(json.dumps(receipt_expectations(plan, json.loads(args.receipt.read_text(encoding="utf-8")))))
            return
    except (OSError, ValueError, InvalidOperation, KeyError, TypeError) as error:
        parser.exit(1, f"Invalid fixture catalog: {error}\n")
    if args.summary:
        print(f"{plan['dataset']} {plan['profile']}: {len(plan['documents'])} documents, "
              f"{len(plan['tables'])} tables, {sum(len(item['payload']['cells']) for item in plan['tables'])} cells")
    else:
        print(json.dumps(plan, indent=2, ensure_ascii=True))


if __name__ == "__main__":
    sys.exit(main())
