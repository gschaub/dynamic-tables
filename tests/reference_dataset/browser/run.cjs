const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { chromium } = require('playwright');
const { checkStock, checkFormats, checkPercent, checkLastColumn, checkResponsive, checkSyncedView,
	positiveID, safeURL } = require('./front.cjs');
const { api, ok, login, scratchPosts, checkEditing, checkBounds,
	checkSyncedEditing, checkUnsyncedEditing, checkOwnershipLifecycle, checkFormattingSave,
	checkCorruption, checkStructuralSave } = require('./editor.cjs');
const { Integrity, IntegrityMismatch, loadExpectations } = require('./integrity.cjs');

const appRoot = path.resolve(__dirname, '../../..');
const publicChecks = {
	'anonymous API denies collection': async ({ publicContext, base }) => {
		const url = new URL('index.php', base);
		url.searchParams.set('rest_route', '/dynamic-table-blocks/v1/tables');
		const response = await publicContext.request.get(url.href, { maxRedirects: 0 });
		try {
			assert.equal(response.status(), 401);
			assert.equal((await response.json()).code, 'rest_forbidden_context');
		} finally {
			await response.dispose();
		}
	},
	'stock sort, hide, reorder and reset': ({ publicPage, receipt, catalog }) => checkStock(publicPage, receipt, catalog),
	'last stock column stays visible': ({ publicPage, receipt, catalog }) => checkLastColumn(publicPage, receipt, catalog),
	'formatted cells, lists and independent table view': ({ publicPage, receipt, catalog }) => checkFormats(publicPage, receipt, catalog),
	'fractional percent renders with configured precision': ({ publicPage, receipt, catalog }) => checkPercent(publicPage, receipt, catalog),
	'synced public views use the same table': ({ publicPage, receipt }) => checkSyncedView(publicPage, receipt),
	'stock remains usable at phone width': ({ publicPage, receipt }) => checkResponsive(publicPage, receipt),
};

function protectedPath(value, allowStdin = false, forOutput = false) {
	if (value === '-' && allowStdin) return 0;
	assert(value && path.isAbsolute(value), 'Use an absolute path outside the Dynamic Tables checkout');
	const resolved = forOutput ? path.join(fs.realpathSync(path.dirname(value)), path.basename(value))
		: fs.realpathSync(value);
	const relative = path.relative(appRoot, resolved);
	assert(relative.startsWith('..' + path.sep) || path.isAbsolute(relative), 'Keep secrets and receipts outside the checkout');
	if (forOutput) assert(!fs.existsSync(resolved), 'Choose a new diagnostic report file');
	return resolved;
}

function readJSON(pathOrStdin) {
	return JSON.parse(fs.readFileSync(pathOrStdin, 'utf8').replace(/^\uFEFF/, ''));
}

async function siteContext(browser, base, options = {}) {
	const allowed = new URL(base).origin;
	const context = await browser.newContext({ serviceWorkers: 'block', locale: 'en-US',
		timezoneId: 'UTC', ...options });
	await context.route('**/*', route => {
		const requested = new URL(route.request().url());
		return requested.origin === allowed ? route.continue() : route.abort();
	});
	return context;
}

async function run() {
	const { values: args } = parseArgs({ options: {
		receipt: { type: 'string' }, site: { type: 'string' }, mode: { type: 'string', default: 'frontend' },
		'fixture-credentials': { type: 'string' }, 'author-credentials': { type: 'string' },
		'report': { type: 'string' }, confirm: { type: 'string' }, 'allow-http': { type: 'boolean' },
		channel: { type: 'string' }, python: { type: 'string' },
		check: { type: 'string', multiple: true }, headed: { type: 'boolean' },
	} });
	const selected = args.check || Object.keys(publicChecks);
	assert(!args.check || (args.mode === 'frontend' && selected.length === new Set(selected).size &&
		selected.every(name => Object.hasOwn(publicChecks, name))), 'Select distinct public checks in frontend mode');
	const receipt = readJSON(protectedPath(args.receipt));
	const base = receipt.identity.url;
	const origin = new URL(base);
	assert(origin.protocol === 'https:' || args['allow-http'] && origin.protocol === 'http:',
		'HTTP requires an explicit isolated-network override');
	safeURL(base, base);
	assert(!origin.search && !origin.hash && base.endsWith('/'), 'Use a canonical WordPress base URL');
	assert(args.site && receipt.complete && args.site === receipt.identity.site, 'Select a complete receipt for the approved site');
	assert(['frontend', 'regression'].includes(args.mode), 'Choose frontend or regression');
	const output = protectedPath(args.report, false, true);
	const catalog = readJSON(path.join(__dirname, '../catalog-v1.json'));
	assert.equal(receipt.identity.dataset, catalog.dataset + '-v' + catalog.version);
	const report = { dataset: receipt.identity.dataset, profile: receipt.identity.profile,
		site: args.site, mode: args.mode, scope: args.check ? selected : args.mode,
		checks: [], scratch: [] };
	let fixture;
	let author;
	if (args.mode === 'regression') {
		report.integrity = { version: 1, phases: [], tables_checked: 0, cells_checked: 0,
			formats: [], discrepancies: [], negative_discrepancies: [] };
		assert(receipt.identity.profile === 'regression' && args.confirm === args.site,
			'Mutating cases require the regression profile and --confirm SITE');
		fixture = readJSON(protectedPath(args['fixture-credentials'], true));
		author = readJSON(protectedPath(args['author-credentials'], !args['fixture-credentials'] || args['fixture-credentials'] !== '-'));
		for (const secret of [fixture, author]) {
			assert(secret.site === args.site && secret.purpose === 'automated-test' && secret.url === base,
				'Credential metadata does not match the approved regression site');
		}
		assert(fixture.profile === 'regression' && fixture.username !== author.username,
			'Use distinct fixture operator and author credentials');
	}
	const browser = await chromium.launch({ ...(args.channel ? { channel: args.channel } : {}),
		headless: !args.headed });
	report.runtime = { browser: browser.version(), playwright: require('playwright/package.json').version };
	async function checkIntegrity(name, callback) {
		try {
			const result = await callback();
			report.integrity.phases.push({ name, result: 'passed' });
			return result;
		} catch (error) {
			const application = error instanceof IntegrityMismatch ||
				(['typed-format-save', 'typed-structural-save'].includes(name) && error.name === 'AssertionError');
			report.integrity.phases.push({ name, result: 'failed',
				category: application ? 'application' : 'test_automation',
				detail: application || error.name === 'AssertionError' ? error.message.split('\n')[0] : error.name });
			return false;
		}
	}
	async function check(name, callback) {
		try {
			await callback();
			report.checks.push({ name, result: 'passed' });
			console.log('PASS ' + name);
			return true;
		} catch (error) {
			let detail = error.name === 'AssertionError' || error instanceof IntegrityMismatch
				? error.message.split('\n')[0] : error.name;
			if (error.name === 'TimeoutError') {
				const operation = /^(locator\.\w+|page\.\w+):/.exec(error.message)?.[1];
				const lines = [...(error.stack || '').matchAll(/editor\.cjs:(\d+):\d+/g)].map(match => match[1]);
				if (lines.length) detail += ' ' + (operation || 'editor operation') + ' at adapter lines ' + lines.join(', ');
			}
			report.checks.push({ name, result: 'failed', error: detail });
			console.error('FAIL ' + name + ' (' + detail + ')');
			return false;
		}
	}
	try {
		let driver, fixtureContext, integrity, account;
		if (args.mode === 'regression') {
			const baseline = await checkIntegrity('before-functional', async () => {
				const expected = loadExpectations(protectedPath(args.receipt), args.python);
				fixtureContext = await siteContext(browser, base);
				driver = await login(fixtureContext, base, fixture);
				account = ok(await api(driver, '/wp/v2/users/me?context=edit'), 'Identify fixture operator');
				const role = readJSON(path.join(__dirname, '../operator-role.json'));
				assert.deepEqual(account.roles, [role.role]);
				assert.equal(account.id, receipt.identity.actor);
				const required = [...role.writer, ...role.browser_cleanup];
				const allowed = new Set([role.role, 'exist', 'level_0', ...required]);
				const capabilities = account.capabilities || {};
				assert(Object.entries(capabilities).every(([name, granted]) => !granted || allowed.has(name)));
				assert(required.every(name => capabilities[name]), 'Fixture operator capabilities are incomplete');
				integrity = new Integrity(expected, async id => {
					const response = await api(driver, '/dynamic-table-blocks/v1/tables/' + id + '?context=edit');
					return response.status === 404 ? null : ok(response, 'Read table for integrity verification');
				}, report.integrity);
				await integrity.verifyAll('before-functional', true);
				return true;
			});
			if (!baseline) {
				process.exitCode = 1;
				return;
			}
		}
		const publicContext = await siteContext(browser, base, { viewport: { width: 1440, height: 900 } });
		const publicPage = await publicContext.newPage();
		for (const name of selected) {
			await check(name, () => publicChecks[name]({ publicContext, publicPage, base, receipt, catalog }));
		}
		if (args.mode === 'regression') {
			const authorContext = await siteContext(browser, base);
			const verifiedAuthor = await check('author cannot edit fixture-owned page', async () => {
				const reader = await login(authorContext, base, author);
				const actor = ok(await api(reader, '/wp/v2/users/me?context=edit'), 'Identify author');
				assert.deepEqual(actor.roles, ['author']);
				assert.notEqual(actor.id, receipt.identity.actor);
				const denied = await api(reader, '/wp/v2/pages/' + receipt.documents['editor-lab'].id + '?context=edit');
				assert.equal(denied.ok, false);
				assert([403, 404].includes(denied.status), 'Expected a restricted fixture page');
				const before = await api(reader, '/dynamic-table-blocks/v1/tables');
				assert.deepEqual(ok(before, 'Read author-visible collection'), [], 'Author saw fixture-owned tables');
			});
			assert(verifiedAuthor, 'Author isolation failed before scratch mutation');
			const editPage = await fixtureContext.newPage();
			const scratch = scratchPosts(driver, account.id, report, integrity);
			try {
				await check('cross-post copies and reference-protected deletion', () =>
					checkOwnershipLifecycle(driver, scratch, receipt));
				await check('create, edit, persist, move, duplicate, undo and delete', () =>
					checkEditing(editPage, driver, base, scratch));
				await check('upper-bound row and column creation', () => checkBounds(editPage, driver, base, scratch));
				await check('synced source updates both consumers', () =>
					checkSyncedEditing(driver, scratch, receipt, publicPage));
				await check('unsynced insertions and edits are independent', () =>
					checkUnsyncedEditing(editPage, driver, base, scratch, receipt));
				const matrix = await checkIntegrity('typed-format-save', () => checkFormattingSave(driver, scratch));
				await checkIntegrity('negative-index-text-only', async () => {
					assert(matrix, 'Typed-save matrix is unavailable for the negative check');
					await checkCorruption(integrity, matrix);
				});
				await checkIntegrity('typed-structural-save', async () => {
					assert(matrix, 'Typed-save matrix is unavailable for the structural check');
					await checkStructuralSave(editPage, base, integrity, matrix);
				});
			} finally {
				const verified = await checkIntegrity('before-cleanup', async () => {
					const owned = await scratch.inventory();
					await integrity.verifyAll('before-cleanup');
					if (report.integrity.discrepancies.length) throw new IntegrityMismatch('Earlier integrity failure');
					const unknown = owned.filter(table => !integrity.tables.has(table.id));
					assert.equal(unknown.length, 0, 'No independent expectation for scratch table IDs ' +
						unknown.map(table => positiveID(table.id)).join(', '));
					return true;
				});
				await editPage.close();
				await check('delete only owned browser scratch objects', () => {
					assert(verified, 'Integrity verification failed before scratch cleanup');
					return scratch.cleanup();
				});
			}
		}
	} finally {
		await browser.close();
		fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
	}
	if (report.checks.some(check => check.result === 'failed') || report.integrity?.discrepancies.length ||
		report.integrity?.phases.some(phase => phase.result === 'failed')) process.exitCode = 1;
}

run().catch(error => {
	// Playwright errors can contain selectors, URLs or values. Keep the console report scoped to named checks.
	console.error('Browser suite failed. See the local redacted report and selected prerequisites (' + error.name + ').');
	process.exitCode = 1;
});
