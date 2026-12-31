# Dynamic Tables regression tests

Run from the application worktree. The [versioned contract](contract-v1.json) lists stable IDs, suite membership, runtime prerequisites, the Northbank dataset and the required release profiles. The runner requires Python 3.10 or later and uses the Node major in [.nvmrc](../.nvmrc). Run PHP with PDO SQLite and Intl enabled. The WordPress runtime also needs Intl, DOM/libxml, and the usual WordPress database driver.

Install the browser adapter from its lockfile. Use its matching Chromium or select an installed Edge or Chrome with the runner's channel option.

~~~powershell
npm.cmd --prefix tests/reference_dataset/browser ci --ignore-scripts
npm.cmd --prefix tests/reference_dataset/browser exec -- playwright install chromium
~~~

## List and run tests

Create a protected directory outside the app checkout and your WordPress sites. Set the PowerShell variable **$runDir** to its absolute path. Use a new report filename for each invocation.

~~~powershell
py -3 -B tests/regression.py list
py -3 -B tests/regression.py run --test php.collection.empty --report "$runDir/named.json"
py -3 -B tests/regression.py run --suite php --suite fixtures --suite node --channel msedge --report "$runDir/selected.json"
py -3 -B tests/regression.py run --full --targets "$runDir/targets.json" --channel msedge --report "$runDir/full.json"
py -3 -B tests/regression.py verify --report "$runDir/full.json"
~~~

Use **--php** with an alternate PHP CLI executable. Where extensions are installed but disabled, append **--php-option=-d --php-option=extension=pdo_sqlite --php-option=-d --php-option=extension=intl**. Omit **--channel** to use the pinned Chromium build. On shells without the Windows launcher, replace **py -3 -B** with **python3 -B**.

Each read-only public browser check can run by itself on the seeded target. The editor and integrity checks depend on the same state. Selecting one of them selects the entire browser regression group, including baseline verification, all functional checks and final readback before cleanup. The REST lifecycle is one named test because the intermediate requests share the created table and draft.

## Prepare disposable WordPress targets

In Local, use two fresh single-site installs with separate databases, English (US), UTC, and the same runtime and theme for a given profile. Use WordPress 7.2 for Northbank v1. Its patterns REST endpoint supplies the author field needed for ownership verification. Turn off PHP error display in HTTP responses and keep error logging enabled in a private location. Start both sites. Follow the [development junction procedure](../DEVELOPMENT.md#switch-the-local-sites-plugin-junction) for worktree verification. Build the checkout first and activate Dynamic Tables on each disposable site. For release acceptance, install and activate the exact candidate ZIP on both sites. Keep it in each site's own plugin directory throughout testing.

1. Keep the collection REST site blank apart from the standard WordPress install, the active plugin and a dedicated Author. Use an empty Dynamic Tables collection. Repeat only after the previous run has verified cleanup or a fresh disposable state has been prepared.
2. On the second site, create a disposable Author and a different Fixture Operator. From Local's site shell, create the **dtbk_fixture_operator** role with WP-CLI. Grant the exact capabilities from [operator-role.json](reference_dataset/operator-role.json) and assign the role only to the disposable Fixture Operator. Retain separate protected JSON credentials for both users. For the browser's Author JSON, use **site**, **url**, **purpose**, **username** and **password**. Use purpose **automated-test** and the same site and URL as the Fixture Operator. The Fixture Operator JSON also needs **profile** set to **regression**.
3. Apply and verify the [Northbank regression seed](reference_dataset/README.md#run-the-writer) on the second site. Use the receipt written by **seed.py apply**, then run **seed.py verify** against it before browser testing. Retain the original receipt and record its SHA-256 with the run. Use **--allow-http** only for an approved isolated target. Keep any staging, fixture credentials, cookies, receipts, diagnostic output and browser artifacts outside the checkout, release ZIP and disposable site's reset boundary.

Point the runner at a protected JSON file of this shape. Paths are absolute and forward slashes work on Windows. The example allows the two isolated HTTP targets explicitly. The runner uses the canonical seeded URL from the receipt.

~~~json
{
  "allow_http": true,
  "collection": {
    "url": "http://dtbk-blank.local/",
    "credentials": "C:/private/dtbk/blank-author.json"
  },
  "northbank": {
    "site": "dtbk-northbank",
    "receipt": "C:/private/dtbk/northbank-receipt.json",
    "fixture_credentials": "C:/private/dtbk/northbank-fixture.json",
    "author_credentials": "C:/private/dtbk/northbank-author.json"
  }
}
~~~

Only the configuration for the selected suites is required. A public-only browser selection needs the seeded site's identity and receipt. The collection credentials file needs **username** and **password**. Run each target exclusively so another editor or run cannot change the starting state. If cleanup is interrupted, retain the report, reconcile only the scratch objects the test created, and prepare a disposable state before retrying.

## Add or debug a test

Add assertions to the relevant test file. Give each independently runnable check a stable ID in [contract-v1.json](contract-v1.json) and map it to its PHP case, Python unittest, Node test title or browser check. Keep existing IDs stable through refactors. Put dependent mutations and their readback in the same execution group. Review whether fixture or release requirements changed, then run the new ID and its suite. The complete contract is required for release.

For fixture tests, the normal unittest command still supports individual methods. For Node assertions, use **node --test** with **--test-name-pattern** in the browser directory. For shell diagnostics on the existing PHP or REST cases, use the direct commands below. Use **--headed** to observe the real browser on the disposable site.

~~~powershell
py -3 -B tests/regression.py run --test browser.public.stock --headed --channel msedge --targets "$runDir/targets.json" --report "$runDir/stock-headed.json"
py -3 -B tests/regression.py run --test integrity.typed-structural-save --headed --channel msedge --targets "$runDir/targets.json" --report "$runDir/editor-headed.json"
py -3 -B -m unittest discover -s tests -p test_regression.py
~~~

Inspect the console, the report and the failing selector or checkpoint in the adapter. Use breakpoints in the driver or Playwright Inspector on a disposable target. Keep captures private, especially around login and the authenticated editor. The regression uses keyboard activation for **Insert Row Below**. Pointer activation timed out during the 2.0.2 qualification and remains open. Record the menu location and hit-test in a separate pointer run in the published editor canvas.

## Result format and release acceptance

The application writes JSON schema **1**. The **scope** object records **mode** (full, suites or test), **requested** selectors, and the expanded **ids**. Each **executions** entry lists the IDs served by one invocation and its observed **exit_code**. A native result is an ordered **results** list of **passed** or **failed**. A browser entry carries the original check names, integrity phases and readback evidence in **browser**, including the receipt digest and the actual browser and Playwright versions. The report records application and suite revisions, runner tool versions, start and finish timestamps, and aggregate **result** and **exit_code**. Exit **0** is success for the requested scope, **1** is a failed or incomplete run, and **2** is an invalid invocation, prerequisite error before execution, or rejected verification. Inspect the outer status and the results together.

For every release, qualify both the **local** and **managed-regression** profiles in the contract. Use a full application report on each profile. Run **verify** on each report. It recomputes coverage and exit-status agreement, rejects partial selections and missing, duplicate or skipped required results, and checks the fourteen browser results and five integrity phases. The **before-functional**, **typed-format-save**, **negative-index-text-only**, **typed-structural-save** and **before-cleanup** phases must pass. Require zero unexpected persisted-cell discrepancies and detection of the deliberate corruption on the expected stable cell and attribute paths. Preserve the before-deletion readbacks and stable-reference comparison. Retain the intentional corruption findings independently of unexpected discrepancies.

Use the exact candidate ZIP on every required profile. For each profile, record the application source revision and suite revision or measured suite fingerprint, candidate version and SHA-256, and evidence that the tested sites ran that archive. Record the observed WordPress, PHP, database, active theme and plugin dependencies, Node, npm, Composer, Python, Playwright and browser versions, along with the fixture profile, catalog/receipt identity and the blank site's starting state. For a managed run also retain the separately verified recovery evidence, including baseline identity, restored build and fixture and final status. A successful restoration leaves the pre-restoration application outcome intact.

The managed Infrastructure entry point currently consumes the browser adapter's default regression mode and legacy check/phase labels. Its schema-2 report remains compatible. Use that evidence for the managed browser and recovery portions while the Infrastructure runner is reviewed for full app-suite orchestration. A schema-2 browser/recovery report alone is insufficient for release. The clean 2.0.2 run **20261230T204149Z-c4654cb2** is the migration reference.

## Direct collection and formatting commands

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
