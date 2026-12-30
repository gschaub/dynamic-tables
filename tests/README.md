# Dynamic Tables collection regression tests

Run these commands from the Dynamic Tables checkout. The suite has no Composer or pip test dependencies.

## Local database and controller checks

Requires PHP 8.1 or later with PDO SQLite enabled. Run:

~~~sh
php tests/collection.php
~~~

On Windows, enable `pdo_sqlite` in the CLI PHP configuration or pass `-d extension=pdo_sqlite` if the extension directory is configured.

Expect seven `PASS` lines and exit code 0. The production persistence code, table API and REST collection handler run against in-memory SQLite with a small `wpdb` adapter and WordPress shims. The tests require an empty result for an empty collection and for a filter with no matches, and verify the returned ID and name for a populated collection. Anonymous and subscriber permission checks must reject requests before any query. Missing collection and related-row tables cause real SQL errors. Both a reported SQL error and an exception must map to `rest_tables_retrieval` with HTTP status 500. Each fixture database exists only for its own case and is discarded when that case finishes.

## Live WordPress checks

The [Northbank release acceptance suite](reference_dataset/README.md#mandatory-persisted-cell-integrity-checks) includes the fourteen browser checks and mandatory persisted cell integrity verification. Run the local number-format coverage with `php tests/render-number.php` with PHP Intl enabled.

Requires Python 3.10 or later, an authorized single-site WordPress test environment with the candidate plugin active and no existing Dynamic Tables fixtures, and an ordinary author test account that can create and delete its own draft and table. Use a quiet test environment during the run. Use the site's canonical URL, including any installation subdirectory. The runner needs direct access to the site. Use HTTPS except where the approved isolated test environment explicitly allows HTTP.

Supply a protected JSON file with string fields `username` and `password`, or pipe that JSON from an authorized secret provider using `--credentials -`. Keep the file outside the checkout and supply its path at runtime. The test keeps the session cookies and REST nonce in memory.

~~~sh
python tests/live_collection.py --site-url "$WP_TEST_URL" --credentials "$WP_TEST_CREDENTIAL_FILE"
~~~

For PowerShell, use `$env:WP_TEST_URL` and `$env:WP_TEST_CREDENTIAL_FILE` if the values are set as environment variables.

| Check | Expected result |
| --- | --- |
| Anonymous collection | HTTP 401, `rest_forbidden_context` |
| Logged-in session with an invalid REST nonce | HTTP 403, `rest_cookie_invalid_nonce` |
| Empty saved collection | HTTP 200 with `[]` |
| Create a draft and save its synthetic table | HTTP 201 for each create |
| Populated saved collection | HTTP 200 containing the new saved table |
| Filter for new tables while the fixture is saved | HTTP 200 with `[]` |
| Retrieve the individual table | HTTP 200 containing the expected cell |
| Delete the synthetic table and its draft | HTTP 200 for each delete and an empty saved collection afterward |

The runner reports pass/fail, generated IDs and exit status. It attempts cleanup even if an assertion fails. Use the environment's recovery procedure if a run is interrupted or cleanup fails. Database fault cases run in the isolated PHP suite. The live suite uses normal WordPress HTTP operations throughout.

Dynamic Tables owns these fixtures, commands and assertions. Use the authorized environment's own procedures to deploy the build, supply runner credentials, isolate the run and restore the site afterward.
