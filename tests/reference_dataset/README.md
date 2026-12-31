# Northbank Tool Library reference dataset

This dataset uses a fictional lending library to show realistic inventory, workshops, deposits and checklists. The same versioned inputs provide known starting states for browser and persistence regressions. The catalog is based on the Dynamic Tables 2.0.2 release source and the reviewed empty-collection correction. [The catalog](catalog-v1.json) contains the data and key expectations. [The offline compiler](plan.py) produces draft specifications, table REST payload templates and read-back assertions. The [fixture writer](seed.py) and [browser adapter](browser/run.cjs) run separately against an explicitly approved test site.

Use the `demo` profile for product walkthroughs and screenshots. Use `regression` on a disposable site for the full catalog and mutation scenarios. Both use synthetic copy, English (US), UTC and local links. Keep the fixture version and profile with captured evidence.

## Proposed catalog

Dimensions are persisted rows × columns. The row count includes a header when present.

| Stable table key | WordPress context | Shape | Demonstration and regression coverage |
| --- | --- | --- | --- |
| `stock` | Stock Room post | 7 × 7 | Header, banding, fixed left column, phone-hidden Guide column and horizontal scrolling. Kit names, counts, deposits, utilization, next-check dates, verification and Site Content links. Includes ties, negative, zero, blank, leap day and 1,200. |
| `sessions` | Workshop Calendar page | 4 × 6 | Time only, local date/time, rich title text, same-site links with and without new tab, a label with no URL, and narrow/wide Site Content cards. Sort and column menus are off. |
| `fees` | Forms and Fees page | 5 × 4 | Decimal, currency and percent formats. Negative credit, fractional percent, rounding-sensitive values, zero, a large grouped value and empty cells. |
| `kit-checks` | Forms and Fees page | 4 × 5 | Standard, toggle, icon and free-form checkbox columns with checked, unchecked and unset cells. The free-form empty option hides an unset cell control. |
| `supplies` | Forms and Fees page | 3 × 1 | Unordered list rendering and a narrow one-column table model. |
| `closing-steps` | Forms and Fees page | 3 × 2 | Ordered list rendering with two text cells per item. |
| `closing-reminder` | Synced `closing-pattern`, used on Workshop Calendar and Tool Care pages | 3 × 2 | One shared table owned by the pattern. Changing its source is expected to update both appearances. |
| `orientation-card` | Unsynced `orientation-pattern`; inserted through the editor on the Orientation post and page during a regression | 3 × 2 | Each insertion is expected to clone the source table into the host with a different table ID and block reference. Editing a clone should leave the other clone and source intact. |
| `minimum` | Editor Lab page, regression only | 1 × 1 | Intentionally empty general-text cell. Distinguishes a valid empty cell from an absent table. |

The Loan Handbook post and the Tool Care page supply local Site Content targets. The regression profile supplies the two empty unsynced hosts and Editor Lab. The first version uses text, excerpts and local links. Optional fixture artwork should be project-generated or licensed, with separate content checksums and alt text. Pin any screenshot theme, viewport and fonts independently of the fixture version.

## Source contracts that shape the fixtures

- The [block schema](../../src/blocks/dynamic-tables/block.json) stores a table ID, a block reference and original post context. The [database schema](../../includes/admin/database-schema.php) stores headers, rows, columns and cells. The block reference fits 15 characters. Positional row and column IDs differ from stable row and column refs. A cell belongs to one coordinate pair. The [entity adapter](../../src/blocks/dynamic-tables/data/table-entity-adapter.js) excludes editor-only border coordinates and transient Site Content data from persistence.
- The [column editor](../../src/blocks/dynamic-tables/components/configure-column-data-types/index.js) exposes general text, number, date/time, checkbox, link and Site Content. Percent uses a fractional raw value. The [server renderer](../../includes/render/render-helper.php) uses PHP Intl with USD formatting and fixed US date display. Site Content resolves a saved post ID and type at render time. The compiler emits stable lookups for those IDs and permalinks.
- The [front-end store](../../src/blocks/dynamic-tables/view.js) supports sorting, hiding, reordering and resetting columns. Header rows stay outside body sorting. Equal keys keep their original order and empty sort values come last in either direction. Verify interaction as view state and verify stored column order separately. The current [body renderer](../../includes/render/render-body.php) leaves filtering disabled. Front-end editing and pagination are outside this catalog. Ordered and unordered lists deliberately use general text.
- The [editor](../../src/blocks/dynamic-tables/edit.js) distinguishes a duplicated dynamic block from an unsynced pattern insertion and clones the referenced table when indicated. The [server maintenance code](../../includes/maintenance.php) can clone cross-owner blocks on qualifying saves. The [REST delete handler](../../includes/dynamic-table-blocks-rest-api.php) protects a still-referenced table. Exercise these paths in the editor because injecting an already-copied payload would bypass the behavior under test.

## Reproducible seed plan

Run from the Dynamic Tables checkout with Python 3.10 or later. The commands generate a summary or a complete logical plan. Redirect the plan to a local artifact outside the checkout when an operator needs to review or retain it.

~~~sh
python tests/reference_dataset/plan.py --profile demo --summary
python tests/reference_dataset/plan.py --profile regression
python -B -m unittest discover -s tests/reference_dataset -p 'test_*.py'
~~~

The demo plan contains seven WordPress objects, eight tables and 134 persisted cells. The regression plan contains ten objects, nine tables and 135 cells before workflow mutations. The compiler checks stable keys, ownership, column formats, supported dimensions, reference collisions, expected shapes and sort order. `bind_table_payloads()` turns document bindings into concrete REST payloads. `assert_table_readback()` checks a REST edit response for owner, coordinates, stable refs, types, canonical values and cell content. Offline tests verify changing site IDs, preserving refs through reordering and rejecting drift.

### WordPress writer

1. Preview against the operator-selected site with a dedicated seed identity. Verify site purpose, the installed plugin and its schema, WordPress version, locale, time zone, available capabilities and required PHP extensions. Show objects to create, objects that already match, blocked steps and conflicts. Scope a run lock to this dataset and target. Seed one site at a time.
2. Create or resolve drafts using the deterministic `dtbk-northbank-tool-library-v1-<fixture-key>` slug, type, author and run marker. Create pattern source objects using the same rule. Set `meta.wp_pattern_sync_status` to `unsynced` for the unsynced pattern and verify the sync mode WordPress returns. Keep the pattern ownership marker in its excerpt so the published content has one block and Gutenberg applies its pattern metadata. Keep a private run receipt. Bind internal links through WordPress query permalinks made from the assigned IDs. This allows links to be constructed before either end is published. The runner records each canonical published permalink for browser navigation. [WordPress pattern API reference](https://make.wordpress.org/core/2023/07/18/miscellaneous-editor-changes-in-wordpress-6-3/).
3. Bind table owner IDs, cell post IDs and internally resolved permalinks. Require links to match the selected site's origin. The compiler derives a 15-hex block reference from the dataset and table key, and positive stable row/column refs from fixture keys. Check for collisions before creating anything. The planned reference is an app identifier, and WordPress assigns the actual object and table IDs. Use `POST /dynamic-table-blocks/v1/tables` with owner and refs. Read back every created record in edit context before writing its block. Match the intended owner with the block reference. Use the fresh returned table ID when serializing the block comment and set the original owner ID and type. For synced consumers insert the WordPress `core/block` with the resolved pattern reference. Leave the unsynced consumers empty until the editor scenario.
4. Re-read the raw document and pattern content and the table records. Assert exact owner, block relationship and cardinality, one cell for each intended coordinate, unique stable references and canonical values. Record fixture key, object ID, owner, table ID/ref, canonical payload digest, application build and target identity. Restart or reopen through the approved workflow, then compare a fresh read to that receipt. Exclude volatile generated URLs and caches from portable comparisons by resolving them through the fixture key map.
5. Retry from the receipt and observed state. A matching completed fixture is a no-op. Before a create, the writer records the intent. If the response is lost, it recovers only an exact owned draft or a table whose owner, stable reference and persisted payload all match. Stop on a missing recorded object, unknown matching slug or ref, mismatched data, duplicate identity, unauthorized access or ambiguous partial state. Keep one active writer for the target. The local receipt lock excludes another process using that same receipt. Use the environment's exclusive test lease to prevent races with a separate workstation or another receipt. After a crash, confirm the process is stopped before removing a stale lock and retain the original receipt.

WordPress can hide other authors' objects from the operator, and this plugin's collection API has limited filtering by reference. Use a dedicated test site and a bounded inventory, fail on ambiguous matches and keep ordinary users from writing into the fixture namespace. The writer does not overwrite drift, prune data or repair schema. Its preview contacts WordPress for authentication and reads current state. The offline compiler is the option for a preview that makes no HTTP requests.

### Run the writer

Use an approved site and protected credential JSON outside the checkout. The writer accepts that path or `--credentials -` to receive JSON on stdin. Supply string fields `site`, `url`, `purpose`, `profile`, `username` and `password`. Use `automated-test` for the regression profile and `demonstration` for the demo profile. The site URL must include its installation subdirectory when applicable. The role is `dtbk_fixture_operator`, with the individual WordPress capabilities described below. The target, profile, normalized catalog digest and authenticated user ID are bound to the receipt. Do not copy receipts between sites.

~~~sh
python tests/reference_dataset/seed.py preview --profile regression --site "$DTBK_SITE" --credentials "$DTBK_FIXTURE_SECRET" --receipt "$DTBK_RECEIPT"
python tests/reference_dataset/seed.py apply --profile regression --site "$DTBK_SITE" --credentials "$DTBK_FIXTURE_SECRET" --receipt "$DTBK_RECEIPT" --confirm "$DTBK_SITE"
python tests/reference_dataset/seed.py verify --profile regression --site "$DTBK_SITE" --credentials "$DTBK_FIXTURE_SECRET" --receipt "$DTBK_RECEIPT"
~~~

The receipt belongs in a private directory outside the checkout and the site's recovery boundary. Use the same absolute path on retries. Add `--allow-http` only for a reviewed isolated LAN or local loopback. Keep the output and receipt outside the application ZIP and protected WordPress datasets. The writer's check of raw post content includes the entire expected block comment and its resolved IDs, as well as the persisted table record.

### Run the browser adapter

Use the [application test runner](../README.md#list-and-run-tests) for named tests, full regression, and headed debugging. The commands below also serve the existing managed runner.

Install the pinned browser dependency with `npm ci --ignore-scripts` in `tests/reference_dataset/browser`. Use the existing project Node version and a compatible approved browser. Supply `--channel chrome` or `--channel msedge` for an installed browser, or provision Chromium for the pinned Playwright version on the runner. Use the same site and verified receipt. A public front-end pass uses an anonymous in-memory browser and makes no writes:

~~~sh
node tests/reference_dataset/browser/run.cjs --mode frontend --site "$DTBK_SITE" --receipt "$DTBK_RECEIPT" --report "$DTBK_BROWSER_REPORT"
~~~

The regression run requires the regression profile, explicit site confirmation and two distinct site-scoped credentials. The fixture operator can create and delete its own scratch posts and patterns. The Author checks public/owned content limits independently. The controller's author export can be wrapped through the approved secret channel with the site and purpose fields used by the browser. Supply either credential file as `-` for stdin, with only one stdin source per invocation.

~~~sh
node tests/reference_dataset/browser/run.cjs --mode regression --site "$DTBK_SITE" --receipt "$DTBK_RECEIPT" --fixture-credentials "$DTBK_FIXTURE_SECRET" --author-credentials "$DTBK_AUTHOR_SECRET" --report "$DTBK_BROWSER_REPORT" --confirm "$DTBK_SITE"
~~~

The regression profile requires Python as well as Node. The Infrastructure runner supplies its interpreter automatically. For a standalone run, use `--python` to select an interpreter explicitly. The adapter avoids tracing credentials and does not save cookies or screenshots. Tests outside WordPress can use `npm test` in the browser directory. Set `DTBK_BROWSER_CHANNEL=msedge` or `chrome` to include the local DOM smoke tests.

### Mandatory persisted cell integrity checks

Before the functional checks, the adapter compiles the catalog and binds document and table identities from the original receipt. It compares every cell with actual authenticated table REST readback. The comparison checks complete content, classes and nested attributes, including `attributes.value`. It matches cells by stable row and column references so a positional move preserves identity. Empty strings, numeric strings, boolean checkbox states, returned ID types, and intentionally edited cells have separate expectations. PHP can encode an empty object-valued map as an empty array.

The scratch matrix combines the catalog's six column types and sixteen formats. It includes rich text, negative and zero amounts, a fractional percentage, leap-day and midnight dates, true, false and empty checkbox values, links with and without targets, and post references with nested metadata. The suite checks cell data after a formatting save and a structural save through the editor. It then deliberately persists an `indexText`-only value on one scratch cell, confirms that the checker reports the removed paths, and restores the approved scratch payload.

Scratch creations and clones have independent expected cells. The driver records intentional edits explicitly and checks affected tables before functional deletions. After all front-end and editor checks, it rereads the seeded tables and surviving scratch tables before general scratch cleanup. The report gives table IDs, stable row and column references, paths, and failure reasons. Unexpected drift fails release acceptance. Infrastructure still runs its separate post-reset `seed.py verify` recovery check and preserves pre-reset integrity findings. If a run is interrupted, reconcile only reported scratch identities or use the disposable site's approved reset.

### Open pointer observation

Playwright located `Insert Row Below` and timed out during pointer activation on the regression site. Keyboard activation and the editor lifecycle passed. Pointer behavior remains unqualified. A separate pointer run should record the menu's location and hit-test result in the published editor canvas.

## Acceptance matrix for the disposable run

| Workflow | Expected result |
| --- | --- |
| Blank site and fresh seed | Before seeding, the existing author regression sees an empty saved collection. Applying the catalog twice keeps the same fixture bindings and object count. A foreign object with a fixture slug/ref produces a conflict and stays intact. |
| Create and edit | In a scratch post, create a 1 × 1 table, add and edit rows and columns, and save/reopen. Compare raw and formatted values. Minimum and maximum editor inputs are 1 to 50 columns and 1 to 1,000 rows. Check invalid inputs outside those ranges in UI validation. Exercise each upper bound with the other dimension small, outside the normal demo seed. |
| Duplicate and move | Duplicate a block in one post and save a copied block in a different scratch post. Check distinct table IDs, block refs and correct ownership. Reorder blocks within the post. Move a row and a column and verify the refs and associated data move together as positional coordinates change. For a cross-post move, first confirm the destination copy is independent, then remove the source through the editor. |
| Synced and unsynced patterns | Inspect both synced hosts and the source, edit only the pattern, and check both hosts show the edit with the same owner. Insert the unsynced pattern through the editor in both fresh hosts. Verify distinct owner/ID/ref pairs and edit one instance to prove independence. Verify sync metadata, serialized content and behavior on the pinned core version. |
| Delete and undo | Try deleting a scratch table while its saved post still references it and expect the existing refusal. Test unsaved removal and undo. Save a block removal, then confirm any cleanup at the documented save/delete boundary. Permanently delete a fixture-owned scratch post and check its table and children are gone. Verify sibling, source and synced pattern tables still resolve. |
| Front-end table and list views | For Stock Room, compare ascending and descending stock order to the catalog including tie order, zero and empty last. Move or hide a column, verify row/cell alignment, keep at least one visible column, then reset and reload. Check independent views with multiple tables on one page. Verify phone/desktop presentation and comparable screenshots with the selected theme. Check list item order and count and the noninteractive Workshop view. |
| Formats and storage | Verify grouped USD, bracketed negatives, fractional percent, leap-day date, midnight time and missing-date behavior. Distinguish false, zero and blank. Verify narrow and wide cards resolve local content and link-only and label-only output are distinct. Compare canonical REST read-back after save, reopen and restart. Record any charset or ICU-dependent display differences. Existing database-fault regression remains isolated from the live database. |
| Persisted cell integrity | Verify the entire seeded cell grid before functional tests and before scratch cleanup. Check affected scratch tables before deletion, verify saves across all formats, and require the deliberate loss case to report the removed attribute paths. |

## Infrastructure and authorization review

- The ordinary author can exercise the earlier own-post suite. The writer requires `read`, `edit_posts`, `edit_pages`, `publish_posts`, `publish_pages`, `edit_published_posts` and `edit_published_pages`. The regression browser also needs `delete_posts` and `delete_published_posts` for its own scratch posts and patterns. Core uses `publish_posts` to create patterns and the plugin checks authority on the owner. Use a separate site-local fixture role on the disposable instance. The writer refuses roles with capabilities outside the [reviewed definition](operator-role.json). Keep credentials separate, out of the repository and out of logs. [WordPress post and pattern capability mappings](https://github.com/WordPress/WordPress/blob/master/wp-includes/post.php).
- Verify the actual WordPress container has PHP `intl`/NumberFormatter and the DOM/libxml PHP features. Verify the REST author and fixture operator can use the selected endpoints, the database charset accepts the sample text, and the environment matches the reviewed theme, locale and time zone. Capture clean results with pinned image/build, dataset hash, runtime versions, seed identity scope and browser configuration. A missing extension is a runtime prerequisite for review, with no change to the existing pilot image.
- Preserve `wp-dev` and its plugin-free `clean-v1` contract. Its reset requires the newest matching coordinated snapshot on all three datasets. Capturing a newer seeded snapshot on that tree would obstruct the existing reset. For repeatable seeded tests, register a separate approved `automated-test` site, set `profile.reference_dataset=northbank-tool-library-v1` and choose its own `standard` baseline. Capture it only after the approved build, seed and reader checks pass. Keep that site's exact site-scoped permissions and run artifacts outside its reset boundary.
- A persistent reference or demo site needs a separate policy with reset disabled. The current registrar generates development intake and deploy delegation only for `automated-test` sites. A durable demo therefore needs a reviewed pinned release installation path and site-specific authorization. No broader SSH, Docker, ZFS or arbitrary WP-CLI delegation is needed. Reference content and snapshots are recoverability artifacts, with no WAN exposure implied.
