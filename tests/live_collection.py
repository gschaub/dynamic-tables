"""Exercise the Dynamic Tables collection API on an authorized, clean test site."""

import argparse
from http.cookiejar import CookieJar
import json
from pathlib import Path
import re
import sys
from time import time_ns
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.request import (
    HTTPCookieProcessor, HTTPRedirectHandler, ProxyHandler, Request, build_opener,
)


TABLES = "/dynamic-table-blocks/v1/tables"
POSTS = "/wp/v2/posts"


class Failure(Exception):
    """A failed assertion or missing prerequisite."""


def require(condition, message):
    if not condition:
        raise Failure(message)


def origin(url):
    parts = urlsplit(url)
    return parts.scheme, parts.hostname, parts.port


class SameOriginRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        require(origin(request.full_url) == origin(newurl), "Unexpected cross-origin redirect")
        return super().redirect_request(request, fp, code, msg, headers, newurl)


class Site:
    def __init__(self, url):
        parts = urlsplit(url)
        require(
            parts.scheme in ("http", "https") and parts.hostname and not any(
                (parts.username, parts.password, parts.query, parts.fragment)
            ),
            "Provide a WordPress base URL without embedded credentials, query or fragment",
        )
        self.url = url.rstrip("/") + "/"
        self.nonce = None
        self.opener = build_opener(
            ProxyHandler({}), HTTPCookieProcessor(CookieJar()), SameOriginRedirect(),
        )

    def request(self, path, *, method="GET", body=None, content_type=None, nonce=None):
        headers = {"Cache-Control": "no-cache"}
        if content_type:
            headers["Content-Type"] = content_type
        if nonce:
            headers["X-WP-Nonce"] = nonce
        request = Request(
            urljoin(self.url, path), data=body, method=method, headers=headers,
        )
        try:
            with self.opener.open(request, timeout=20) as response:
                return response.status, response.read()
        except HTTPError as error:
            with error:
                return error.code, error.read()

    def login(self, username, password):
        status, _ = self.request("wp-login.php")
        require(status == 200, f"WordPress login page returned HTTP {status}")
        status, _ = self.request(
            "wp-login.php", method="POST",
            body=urlencode({
                "log": username, "pwd": password, "testcookie": "1",
                "redirect_to": urljoin(self.url, "wp-admin/"),
            }).encode(),
            content_type="application/x-www-form-urlencoded",
        )
        require(status == 200, f"WordPress login returned HTTP {status}")
        status, data = self.request("wp-admin/admin-ajax.php?action=rest-nonce")
        require(status == 200 and re.fullmatch(rb"[a-z0-9]{10}", data.strip()),
                f"Could not obtain a REST nonce through WordPress (HTTP {status})")
        self.nonce = data.decode().strip()

    def rest(self, route, *, method="GET", payload=None, query=None, nonce=None):
        params = {"rest_route": route, **(query or {})}
        status, body = self.request(
            "index.php?" + urlencode(params, doseq=True), method=method,
            body=json.dumps(payload).encode() if payload is not None else None,
            content_type="application/json" if payload is not None else None,
            nonce=self.nonce if nonce is None else nonce,
        )
        try:
            return status, json.loads(body)
        except (UnicodeError, ValueError):
            raise Failure(f"{method} {route} returned non-JSON (HTTP {status})") from None


def expect(result, expected_status, description, code=None):
    status, body = result
    error_code = body.get("code") if isinstance(body, dict) else None
    detail = error_code if isinstance(error_code, str) and re.fullmatch(
        r"[a-zA-Z0-9_]{1,80}", error_code
    ) else "none"
    require(status == expected_status and (code is None or code == error_code),
            f"{description}: expected HTTP {expected_status}, got {status} (code {detail})")
    return body


def run(site, credentials):
    anonymous = Site(site.url)
    expect(anonymous.rest(TABLES), 401, "Anonymous collection", "rest_forbidden_context")
    print("PASS anonymous collection denied (401)")

    site.login(credentials["username"], credentials["password"])
    account = expect(site.rest("/wp/v2/users/me", query={"context": "edit"}), 200, "Identify test author")
    require(account.get("roles") == ["author"], "Use an ordinary Author for the blank collection test")
    expect(site.rest(TABLES, nonce="invalid"), 403, "Invalid REST nonce", "rest_cookie_invalid_nonce")
    print("PASS collection denied with invalid REST nonce (403)")

    empty = expect(site.rest(TABLES), 200, "Empty saved collection")
    require(empty == [], "Expected an empty saved collection. Use a clean test site.")
    print("PASS empty saved collection (200 [])")

    fixture = json.loads((Path(__file__).parent / "fixtures" / "saved-table.json").read_text())
    # Match generateBlockTableRef() in the editor and its 15-character schema limit.
    run_id = format(time_ns() // 1_000_000, "x")
    draft_id = table_id = None
    try:
        draft = expect(site.rest(POSTS, method="POST", payload={
            "title": f"Dynamic Tables regression {run_id}", "status": "draft",
        }), 201, "Create synthetic draft")
        draft_id = int(draft["id"])
        print(f"Created synthetic draft {draft_id}")

        fixture["header"].update({
            "post_id": draft_id,
            "block_table_ref": run_id,
        })
        created = expect(site.rest(TABLES, method="POST", payload=fixture), 201, "Create table")
        table_id = int(created["id"])
        print(f"PASS table creation (201, table {table_id})")

        collection = expect(site.rest(TABLES), 200, "List saved tables")
        require(isinstance(collection, list) and len(collection) == 1, "Expected exactly one saved table")
        table = collection[0]
        require(int(table["id"]) == table_id, "Collection returned a different table")
        require(table["header"]["status"] == "saved", "Collection did not return a saved table")
        require(table["header"]["table_name"] == fixture["header"]["table_name"], "Wrong table name")
        print("PASS non-empty saved collection (200, expected saved table)")

        filtered = expect(site.rest(TABLES, query={"status[]": ["new"]}), 200, "Filter saved tables")
        require(filtered == [], "A filter for new tables must exclude the saved fixture")
        print("PASS filtered collection with no matches (200 [])")

        item = expect(site.rest(f"{TABLES}/{table_id}", query={"context": "edit"}), 200, "Get table")
        require(int(item["id"]) == table_id, "Single-table retrieval returned a different table")
        require(len(item["cells"]) == 1 and item["cells"][0]["content"] == fixture["cells"][0]["content"],
                "Single-table retrieval did not return the synthetic cell")
        print("PASS single-table retrieval (200, expected cell)")
    finally:
        # The table permission check requires the owning draft to still exist.
        try:
            if table_id is not None:
                expect(site.rest(f"{TABLES}/{table_id}", method="DELETE"), 200, "Clean up table")
                print(f"Removed synthetic table {table_id}")
        finally:
            if draft_id is not None:
                expect(site.rest(f"{POSTS}/{draft_id}", method="DELETE", query={"force": "true"}),
                       200, "Clean up synthetic draft")
                print(f"Removed synthetic draft {draft_id}")

    require(expect(site.rest(TABLES), 200, "Post-cleanup collection") == [],
            "Expected an empty saved collection after cleanup")
    print("PASS collection empty again after cleanup (200 [])")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site-url", required=True, help="Authorized WordPress base URL")
    parser.add_argument("--credentials", required=True, help="Protected JSON file, or - for stdin")
    args = parser.parse_args()
    try:
        if args.credentials == "-":
            credentials = json.load(sys.stdin)
        else:
            with Path(args.credentials).open(encoding="utf-8") as handle:
                credentials = json.load(handle)
        require(
            isinstance(credentials, dict) and all(
                isinstance(credentials.get(key), str) and credentials[key]
                for key in ("username", "password")
            ),
            "Credentials must contain a username and password",
        )
        run(Site(args.site_url), credentials)
    except Failure as error:
        print(f"FAIL {error}", file=sys.stderr)
        return 1
    except (OSError, URLError, ValueError, KeyError, IndexError, TypeError) as error:
        print(f"FAIL unexpected connection, configuration or response error ({type(error).__name__})",
              file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
