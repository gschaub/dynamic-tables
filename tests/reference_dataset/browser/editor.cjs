const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { positiveID, safeURL } = require('./front.cjs');
const { cellData, discrepancies, editorTable } = require('./integrity.cjs');

const BLOCK = 'dynamic-table-blocks/dynamic-table-blocks';
const TABLE = '/dynamic-table-blocks/v1/tables';
const POSTS = '/wp/v2/posts';
const PATTERNS = '/wp/v2/blocks';
const INVENTORY = TABLE + '?context=edit&per_page=100&' +
	new URLSearchParams(['saved', 'new', 'loaded', 'unknown', 'deleted', 'orphan', 'corrupted']
		.map(status => ['status[]', status])).toString();
const sessions = new WeakMap();

async function api(page, path, method = 'GET', data) {
	assert(path.startsWith('/') && !path.startsWith('//'), 'Invalid REST route');
	const session = sessions.get(page.context());
	assert(session, 'Missing in-memory WordPress session');
	const parsed = new URL(path, 'https://rest.invalid');
	const url = new URL('index.php', session.base);
	url.search = parsed.search;
	url.searchParams.set('rest_route', parsed.pathname);
	const response = await page.request.fetch(safeURL(session.base, url.href), {
		method, data, maxRedirects: 0, headers: { 'X-WP-Nonce': session.nonce, 'Cache-Control': 'no-cache' },
	});
	try {
		const value = await response.json();
		return response.ok() ? { ok: true, value } : { ok: false, status: response.status(), code: value.code };
	} finally {
		await response.dispose();
	}
}

function ok(result, label) {
	assert.equal(result.ok, true, label + ' failed (' + (result.code || 'unknown') + ')');
	return result.value;
}

async function login(context, base, credentials) {
	const page = await context.newPage();
	await page.goto(safeURL(base, 'wp-login.php'), { waitUntil: 'domcontentloaded' });
	await page.locator('#user_login').fill(credentials.username);
	await page.locator('#user_pass').fill(credentials.password);
	await page.locator('#wp-submit').click();
	await page.waitForURL(url => url.origin === new URL(base).origin && url.pathname.includes('/wp-admin/'));
	const response = await page.request.get(safeURL(base, 'wp-admin/admin-ajax.php?action=rest-nonce'), { maxRedirects: 0 });
	try {
		const nonce = (await response.text()).trim();
		assert(response.ok() && /^[a-z0-9]{10}$/.test(nonce), 'WordPress did not issue a REST nonce');
		sessions.set(context, { base, nonce });
	} finally {
		await response.dispose();
	}
	return page;
}

async function editor(page, base, id) {
	const response = await page.goto(safeURL(base, 'wp-admin/post.php?post=' + positiveID(id) + '&action=edit'),
		{ waitUntil: 'domcontentloaded' });
	assert.equal(response.status(), 200, 'Could not load the scratch editor');
	await page.waitForFunction(post => {
		const store = window.wp?.data?.select('core/editor');
		return Number(store?.getCurrentPostId?.()) === post && typeof window.wp?.blocks?.createBlock === 'function';
	}, id);
	await page.evaluate(() => {
		const data = window.wp.data;
		if (data.select('core/edit-post')?.isFeatureActive?.('welcomeGuide')) {
			data.dispatch('core/edit-post').toggleFeature('welcomeGuide');
		}
	});
	const guide = page.getByRole('dialog').filter({ has: page.locator('.components-guide__page') });
	if (await guide.isVisible()) {
		await guide.locator('.components-modal__header button').click();
		await guide.waitFor({ state: 'hidden' });
	}
}

async function save(page) {
	const success = await page.evaluate(async () => {
		await window.wp.data.dispatch('core/editor').savePost();
		return window.wp.data.select('core/editor').didPostSaveRequestSucceed();
	});
	assert(success, 'Gutenberg did not report a successful save');
}

async function eventually(read, predicate, message) {
	let last;
	for (let i = 0; i < 36; i++) {
		last = await read();
		if (predicate(last)) return last;
		await new Promise(resolve => setTimeout(resolve, 250));
	}
	assert(predicate(last), message);
}

async function persistedBlocks(page, route, id) {
	const record = ok(await api(page, route + '/' + positiveID(id) + '?context=edit&_fields=content.raw'), 'Read raw post');
	return serializedReferences(record.content.raw);
}

function serializedReferences(raw) {
	return [...raw.matchAll(/<!--\s+wp:(dynamic-table-blocks\/dynamic-table-blocks|block)\s+(\{.*?\})\s+\/-->/gs)]
		.map(match => ({ name: match[1] === 'block' ? 'core/block' : match[1], attributes: JSON.parse(match[2]) }));
}

function dtbk(blocks) {
	return blocks.filter(block => block.name === BLOCK && Number(block.attributes.table_id) > 0);
}

async function table(page, id) {
	return ok(await api(page, TABLE + '/' + positiveID(Number(id)) + '?context=edit'), 'Read persisted table');
}

function owner(table, ownerID, block) {
	assert.equal(Number(table.header.post_id), ownerID, 'Wrong WordPress owner');
	assert.equal(Number(block.attributes.table_id), table.id, 'Block points to the wrong table');
	assert.equal(block.attributes.block_table_ref, table.header.block_table_ref, 'Block and table references disagree');
}

function refs(parts, key) {
	return parts.map(item => Number(item[key]));
}

function cellContent(table, rowRef, colRef) {
	const row = table.rows.find(item => Number(item.row_ref) === rowRef);
	const col = table.columns.find(item => Number(item.column_ref) === colRef);
	assert(row && col, 'Stable coordinate disappeared');
	return table.cells.find(cell => Number(cell.row_id) === Number(row.row_id) &&
		Number(cell.column_id) === Number(col.column_id))?.content;
}

async function insertTable(page) {
	return page.evaluate(name => {
		const block = window.wp.blocks.createBlock(name);
		window.wp.data.dispatch('core/block-editor').insertBlocks(block);
		return block.clientId;
	}, BLOCK);
}

function cell(canvas, row, col) {
	return canvas.locator('[data-cell-id][data-row="' + row + '"][data-col="' + col + '"]');
}

async function structureAction(page, canvas, handle, action) {
	const trigger = canvas.getByRole('button', { name: handle, exact: true });
	await trigger.click();
	const menuID = await trigger.and(canvas.locator('[aria-controls]')).getAttribute('aria-controls');
	// Gutenberg includes the shortcut in the accessible name. Match the visible action label.
	const menuItem = scope => scope.locator('[role="menu"][id=' + JSON.stringify(menuID) + ']')
		.getByRole('menuitem').filter({ has: scope.getByText(action, { exact: true }) });
	const portal = menuItem(page);
	const inline = menuItem(canvas);
	const item = await eventually(async () => {
		if (await portal.isVisible()) return portal;
		if (await inline.isVisible()) return inline;
		return null;
	}, Boolean, 'Table structure menu action is unavailable: ' + action);
	// Let the popover finish moving focus to its first item before choosing an action.
	await eventually(
		() => item.evaluate(node => node.closest('[role="menu"]').contains(node.ownerDocument.activeElement)),
		Boolean, 'Table structure menu action is unavailable: focus did not enter the menu for ' + action
	);
	await item.press('Enter');
	await trigger.and(canvas.locator('[aria-expanded="false"]')).waitFor();
}

async function setText(canvas, row, col, value) {
	const target = cell(canvas, row, col);
	// Typing starts the editor in an empty cell before its RichText has a visible box.
	await target.press(value[0]);
	const edit = target.locator('.dtbk-cell-general-content[contenteditable="true"]');
	await edit.filter({ hasText: value[0] }).waitFor({ state: 'attached' });
	await edit.pressSequentially(value.slice(1));
}

async function addTable(page, dimensions) {
	await page.waitForFunction(name => Boolean(window.wp?.blocks?.getBlockType(name)), BLOCK);
	const canvas = await canvasFor(page);
	const clientId = await insertTable(page);
	const form = canvas.locator('form.blocks-table__placeholder-form');
	await form.getByLabel('Table creation method:', { exact: true }).selectOption('new');
	const rows = form.getByLabel('Table Rows', { exact: true });
	const cols = form.getByLabel('Table Columns', { exact: true });
	const submit = form.getByRole('button', { name: 'Create Table', exact: true });
	await form.getByLabel('Table Name', { exact: true }).fill('Northbank scratch ' + dimensions.join('x'));
	assert.equal(await rows.getAttribute('min'), '1');
	assert.equal(await cols.getAttribute('min'), '1');
	assert.equal(await rows.getAttribute('max'), '1000');
	assert.equal(await cols.getAttribute('max'), '50');
	await rows.fill('1001');
	await rows.press('Tab');
	assert(Number(await rows.inputValue()) <= 1000 || await submit.isDisabled() ||
		!await rows.evaluate(input => input.checkValidity()), 'Editor accepted too many rows');
	await rows.fill(String(dimensions[0]));
	await cols.fill('51');
	await cols.press('Tab');
	assert(Number(await cols.inputValue()) <= 50 || await submit.isDisabled() ||
		!await cols.evaluate(input => input.checkValidity()), 'Editor accepted too many columns');
	await cols.fill(String(dimensions[1]));
	await submit.click();
	await form.waitFor({ state: 'hidden' });
	await page.waitForFunction(id => {
		const attributes = window.wp.data.select('core/block-editor').getBlockAttributes(id);
		return Number(attributes?.table_id) > 0 && Boolean(attributes.block_table_ref);
	}, clientId);
	return clientId;
}

async function canvasFor(page) {
	await page.waitForFunction(() => document.querySelector('iframe[name="editor-canvas"]')?.contentDocument
		?.querySelector('.editor-styles-wrapper') || document.querySelector('.editor-styles-wrapper'));
	return await page.locator('iframe[name="editor-canvas"]').count()
		? page.frameLocator('iframe[name="editor-canvas"]') : page;
}

function scratchPosts(driver, actor, report, integrity) {
	const run = randomUUID().slice(0, 12);
	const created = [];
	return {
		integrity,
		async inventory() {
			const tables = ok(await api(driver, INVENTORY), 'Read scratch table inventory');
			assert(tables.length < 100, 'Scratch inventory exceeds the reviewed size');
			return tables.filter(table => created.some(entry => entry.id === Number(table.header.post_id)));
		},
		async create(route = POSTS, data = {}) {
			const record = ok(await api(driver, route, 'POST', {
				title: 'Northbank browser scratch ' + run + '-' + (created.length + 1),
				slug: 'dtbk-scratch-' + run + '-' + (created.length + 1), status: 'draft', ...data,
			}), 'Create browser scratch object');
			assert.equal(record.author, actor, 'Scratch object has unexpected author');
			const entry = { route, id: positiveID(record.id), slug: record.slug };
			assert(entry.slug.startsWith('dtbk-scratch-' + run + '-'), 'Scratch slug changed');
			created.push(entry);
			report.scratch.push(entry);
			return entry;
		},
		async remove(entry) {
			const current = ok(await api(driver, entry.route + '/' + entry.id + '?context=edit'), 'Check scratch owner');
			assert.equal(current.author, actor, 'Refusing to remove another author’s object');
			assert.equal(current.slug, entry.slug, 'Refusing to remove a changed scratch slug');
			const attached = new Set(dtbk(serializedReferences(current.content.raw))
				.map(block => Number(block.attributes.table_id)));
			const owned = (await this.inventory()).filter(item => Number(item.header.post_id) === entry.id);
			for (const table of owned) await integrity.verify(table.id, 'before-delete');
			for (const table of owned) {
				if (!attached.has(table.id)) {
					ok(await api(driver, TABLE + '/' + positiveID(table.id), 'DELETE'), 'Remove unattached scratch table');
				}
			}
			ok(await api(driver, entry.route + '/' + entry.id + '?force=true', 'DELETE'), 'Remove browser scratch object');
			for (const table of owned) integrity.deleted(table.id);
			entry.removed = true;
		},
		async cleanup() {
			const failures = [];
			for (const item of [...created].reverse().filter(item => !item.removed)) {
				try { await this.remove(item); } catch (error) { failures.push(item.id); }
			}
			assert.deepEqual(failures, [], 'Scratch objects need an approved reset or cleanup');
		},
	};
}

async function checkEditing(page, driver, base, scratch) {
	const document = await scratch.create();
	await editor(page, base, document.id);
	const clientId = await addTable(page, [1, 1]);
	const tableID = positiveID(await page.evaluate(id =>
		Number(window.wp.data.select('core/block-editor').getBlockAttributes(id).table_id), clientId));
	const initial = await table(driver, tableID);
	scratch.integrity.track(tableID, document.id, 'editor-created', editorTable(initial, 1, 1));
	await scratch.integrity.verify(tableID, 'editor-create');
	const canvas = await canvasFor(page);
	await cell(canvas, 1, 1).waitFor();
	await structureAction(page, canvas, 'Row 1 options', 'Insert Row Below');
	await cell(canvas, 2, 1).waitFor();
	await structureAction(page, canvas, 'Column A options', 'Insert Column Right');
	await cell(canvas, 1, 2).waitFor();
	await setText(canvas, 1, 1, 'Northbank drill');
	await page.keyboard.press('Tab');
	await eventually(() => cell(canvas, 1, 2).evaluate(node => node.contains(node.ownerDocument.activeElement)),
		Boolean, 'Tab did not move grid focus to row 1, column 2');
	await page.keyboard.press('ArrowDown');
	await eventually(() => cell(canvas, 2, 2).evaluate(node => node.contains(node.ownerDocument.activeElement)),
		Boolean, 'Arrow Down did not move grid focus to row 2, column 2');
	await setText(canvas, 2, 2, 'Return tray');
	await save(page);
	const initialBlocks = await eventually(() => persistedBlocks(page, POSTS, document.id),
		items => dtbk(items).length === 1, 'New block was not persisted');
	const first = dtbk(initialBlocks)[0];
	const saved = await eventually(() => table(driver, first.attributes.table_id),
		record => record.cells.some(cell => cell.content.includes('Northbank drill')) &&
			record.cells.some(cell => cell.content.includes('Return tray')), 'New cells were not persisted');
	owner(saved, document.id, first);
	assert.equal(saved.rows.length, 2);
	assert.equal(saved.columns.length, 2);
	assert.equal(saved.id, tableID);
	scratch.integrity.replaceScratchExpectation(saved.id, editorTable(saved, 2, 2, {
		'1/1': 'Northbank drill', '2/2': 'Return tray',
	}));
	await scratch.integrity.verify(saved.id, 'editor-save');
	const rowRefs = refs(saved.rows, 'row_ref');
	const colRefs = refs(saved.columns, 'column_ref');
	await page.reload();
	await cell(await canvasFor(page), 1, 1).waitFor();
	const reopened = await table(driver, saved.id);
	assert.deepEqual(refs(reopened.rows, 'row_ref'), rowRefs);
	assert.match(cellContent(reopened, rowRefs[0], colRefs[0]), /Northbank drill/);
	const reloadedCanvas = await canvasFor(page);
	const firstCell = cell(reloadedCanvas, 1, 1);
	// Border handles are off after reload, but the grid's move shortcuts still apply.
	await firstCell.press('Alt+ArrowDown');
	await firstCell.press('Alt+ArrowRight');
	await save(page);
	const moved = await eventually(() => table(driver, saved.id), record =>
		refs(record.rows, 'row_ref')[0] === rowRefs[1] && refs(record.columns, 'column_ref')[0] === colRefs[1],
	'Row and column positions did not move with stable refs');
	assert.match(cellContent(moved, rowRefs[0], colRefs[0]), /Northbank drill/);
	assert.match(cellContent(moved, rowRefs[1], colRefs[1]), /Return tray/);
	await scratch.integrity.verify(saved.id, 'editor-reorder');

	await page.evaluate(name => {
		const data = window.wp.data;
		const source = data.select('core/block-editor').getBlocks().find(block => block.name === name);
		const editorStore = data.dispatch('core/block-editor');
		editorStore.insertBlocks(window.wp.blocks.createBlock('core/paragraph', { content: 'Scratch separator' }));
		editorStore.duplicateBlocks([source.clientId]);
	}, BLOCK);
	await eventually(() => page.evaluate(name => window.wp.data.select('core/block-editor').getBlocks()
		.filter(block => block.name === name).map(block => Number(block.attributes.table_id)), BLOCK),
		ids => ids.length === 2 && ids.every(id => id > 0) && ids[0] !== ids[1], 'Editor duplicate did not clone');
	await page.evaluate(name => {
		const store = window.wp.data;
		const blocks = store.select('core/block-editor').getBlocks();
		const duplicate = blocks.filter(block => block.name === name)[1];
		store.dispatch('core/block-editor').moveBlocksToPosition([duplicate.clientId], '', '', 0);
	}, BLOCK);
	await save(page);
	const copies = dtbk(await persistedBlocks(page, POSTS, document.id));
	assert.equal(copies.length, 2);
	assert.notEqual(copies[0].attributes.table_id, saved.id, 'Moved duplicate should precede its source');
	const duplicate = await table(driver, copies[0].attributes.table_id);
	owner(duplicate, document.id, copies[0]);
	assert.notEqual(duplicate.header.block_table_ref, saved.header.block_table_ref);
	assert.deepEqual(duplicate.cells.map(item => item.content), moved.cells.map(item => item.content));
	scratch.integrity.clone(duplicate.id, document.id, 'editor-duplicate', saved.id);
	await scratch.integrity.verify(duplicate.id, 'duplicate');

	const copiedContent = await page.evaluate(name => {
		const source = window.wp.data.select('core/block-editor').getBlocks()
			.find(block => block.name === name);
		return window.wp.blocks.serialize([source]);
	}, BLOCK);
	const destination = await scratch.create(POSTS, { content: copiedContent });
	const copied = dtbk(await persistedBlocks(page, POSTS, destination.id))[0];
	assert(copied, 'Copied block is absent from the destination');
	const newOwner = await table(driver, copied.attributes.table_id);
	owner(newOwner, destination.id, copied);
	assert.notEqual(newOwner.id, duplicate.id, 'Cross-post copy reused the source table');
	assert.notEqual(newOwner.header.block_table_ref, duplicate.header.block_table_ref);
	assert.deepEqual(newOwner.cells.map(item => item.content), duplicate.cells.map(item => item.content));
	scratch.integrity.clone(newOwner.id, destination.id, 'editor-cross-post-copy', duplicate.id);
	await scratch.integrity.verify(newOwner.id, 'cross-post-copy');

	const blocked = await api(page, TABLE + '/' + duplicate.id, 'DELETE');
	assert.equal(blocked.status, 409);
	assert.equal(blocked.code, 'rest_table_still_referenced');
	await page.evaluate(name => {
		const data = window.wp.data;
		const first = data.select('core/block-editor').getBlocks().find(block => block.name === name);
		data.dispatch('core/block-editor').removeBlock(first.clientId);
	}, BLOCK);
	await eventually(() => page.evaluate(name => window.wp.data.select('core/block-editor').getBlocks()
		.filter(block => block.name === name).length, BLOCK), count => count === 1, 'Block removal did not reach the editor');
	await page.getByRole('button', { name: /^Undo\b/ }).click();
	await eventually(() => page.evaluate(name => window.wp.data.select('core/block-editor').getBlocks()
		.filter(block => block.name === name).length, BLOCK), count => count === 2, 'Undo did not restore the removed block');
	await scratch.integrity.verify(duplicate.id, 'before-delete');
	await page.evaluate(name => {
		const data = window.wp.data;
		const first = data.select('core/block-editor').getBlocks().find(block => block.name === name);
		data.dispatch('core/block-editor').removeBlock(first.clientId);
	}, BLOCK);
	await save(page);
	assert.equal(dtbk(await persistedBlocks(page, POSTS, document.id)).length, 1, 'Removed block remains persisted');
	const unmounted = await api(page, TABLE + '/' + duplicate.id + '?context=edit');
	if (unmounted.ok) ok(await api(page, TABLE + '/' + duplicate.id, 'DELETE'), 'Remove unreferenced table');
	assert.equal((await api(page, TABLE + '/' + duplicate.id, 'GET')).status, 404);
	scratch.integrity.deleted(duplicate.id);
	await scratch.remove(document);
	assert.equal((await api(driver, TABLE + '/' + saved.id)).status, 404, 'Post deletion retained its table');
	owner(await table(driver, newOwner.id), destination.id, copied);
}

async function checkBounds(page, driver, base, scratch) {
	for (const [rowCount, colCount] of [[1, 50], [1000, 1]]) {
		const document = await scratch.create();
		await editor(page, base, document.id);
		await addTable(page, [rowCount, colCount]);
		await save(page);
		const blocks = dtbk(await eventually(() => persistedBlocks(page, POSTS, document.id),
			items => dtbk(items).length === 1, 'Upper-bound table was not persisted'));
		const saved = await table(driver, blocks[0].attributes.table_id);
		owner(saved, document.id, blocks[0]);
		assert.equal(saved.rows.length, rowCount);
		assert.equal(saved.columns.length, colCount);
		assert.equal(saved.cells.length, rowCount * colCount);
		scratch.integrity.track(saved.id, document.id, 'editor-bounds-' + rowCount + 'x' + colCount,
			editorTable(saved, rowCount, colCount));
		await scratch.remove(document);
	}
}

async function checkOwnershipLifecycle(driver, scratch, receipt) {
	const initial = dtbk(await persistedBlocks(driver, POSTS, receipt.documents['stock-room'].id))[0];
	assert(initial, 'Source block is missing');
	const original = await table(driver, initial.attributes.table_id);
	const code = attributes => '<!-- wp:' + BLOCK + ' ' + JSON.stringify(attributes) + ' /-->';
	const source = await scratch.create(POSTS, { content: code(initial.attributes) });
	const sourceBlock = dtbk(await persistedBlocks(driver, POSTS, source.id))[0];
	const sourceTable = await table(driver, sourceBlock.attributes.table_id);
	owner(sourceTable, source.id, sourceBlock);
	const destination = await scratch.create(POSTS, { content: code(sourceBlock.attributes) });
	const destinationBlock = dtbk(await persistedBlocks(driver, POSTS, destination.id))[0];
	const destinationTable = await table(driver, destinationBlock.attributes.table_id);
	owner(destinationTable, destination.id, destinationBlock);
	assert.equal(new Set([original, sourceTable, destinationTable].map(item => item.header.block_table_ref)).size, 3);
	assert.equal(new Set([original, sourceTable, destinationTable].map(item => item.id)).size, 3);
	assert.deepEqual(destinationTable.cells.map(item => item.content), original.cells.map(item => item.content));
	scratch.integrity.clone(sourceTable.id, source.id, 'owned-source-copy', 'stock');
	scratch.integrity.clone(destinationTable.id, destination.id, 'owned-destination-copy', 'stock');
	await scratch.integrity.verify(destinationTable.id, 'cross-post-copy');
	const denied = await api(driver, TABLE + '/' + sourceTable.id, 'DELETE');
	assert.equal(denied.status, 409);
	assert.equal(denied.code, 'rest_table_still_referenced');
	await scratch.remove(source);
	assert.equal((await api(driver, TABLE + '/' + sourceTable.id)).status, 404);
	owner(await table(driver, destinationTable.id), destination.id, destinationBlock);
	owner(await table(driver, original.id), receipt.documents['stock-room'].id, initial);
}

async function checkSyncedEditing(driver, scratch, receipt, browserPage = driver) {
	const original = receipt.documents['closing-pattern'].id;
	const source = ok(await api(driver, PATTERNS + '/' + positiveID(original) + '?context=edit'), 'Read synced source');
	const pattern = await scratch.create(PATTERNS, { status: 'publish', content: source.content.raw });
	const reference = '<!-- wp:block {"ref":' + pattern.id + '} /-->';
	const hosts = [await scratch.create(POSTS, { content: reference, status: 'publish' }),
		await scratch.create(POSTS, { content: reference, status: 'publish' })];
	const blocks = dtbk(await persistedBlocks(driver, PATTERNS, pattern.id));
	assert.equal(blocks.length, 1, 'Synced scratch pattern lost its table');
	const scratchTable = await table(driver, blocks[0].attributes.table_id);
	owner(scratchTable, pattern.id, blocks[0]);
	assert.notEqual(scratchTable.id, receipt.tables['closing-reminder'].id);
	scratch.integrity.clone(scratchTable.id, pattern.id, 'synced-scratch', 'closing-reminder');
	await scratch.integrity.verify(scratchTable.id, 'synced-copy');
	// Use the table API used by Gutenberg to edit the shared entity, then read both consumers.
	const text = 'Northbank shared updated';
	const cells = scratchTable.cells.map(item => Number(item.row_id) === 1 && Number(item.column_id) === 1
		? { ...item, content: text, attributes: { ...item.attributes, value: { ...item.attributes.value, indexText: text } } }
		: item);
	scratch.integrity.changeText(scratchTable.id, 1, 1, text);
	ok(await api(driver, TABLE + '/' + scratchTable.id, 'POST', { id: scratchTable.id,
		header: scratchTable.header, rows: scratchTable.rows, columns: scratchTable.columns, cells }),
	'Update shared pattern table');
	const refreshed = await table(driver, scratchTable.id);
	assert(refreshed.cells.some(item => item.content === 'Northbank shared updated'), 'Shared table edit was not persisted');
	await scratch.integrity.verify(scratchTable.id, 'synced-save');
	for (const host of hosts) {
		const raw = ok(await api(driver, POSTS + '/' + host.id + '?context=edit'), 'Read synced consumer');
		await browserPage.goto(safeURL(receipt.identity.url, raw.link));
		await browserPage.locator('#dtbk-table-' + scratchTable.id + '-grid')
			.getByText('Northbank shared updated', { exact: true }).waitFor();
		const referenceBlocks = await persistedBlocks(driver, POSTS, host.id);
		assert.equal(referenceBlocks.find(block => block.name === 'core/block').attributes.ref, pattern.id);
	}
	const originalTable = await table(driver, receipt.tables['closing-reminder'].id);
	assert(!originalTable.cells.some(item => item.content === 'Northbank shared updated'), 'Original pattern was edited');
}

async function checkUnsyncedEditing(page, driver, base, scratch, receipt) {
	const source = await table(driver, receipt.tables['orientation-card'].id);
	const clones = [];
	for (let index = 0; index < 2; index++) {
		const host = await scratch.create();
		await editor(page, base, host.id);
		const name = 'core/block/' + positiveID(receipt.documents['orientation-pattern'].id);
		await page.waitForFunction(patternName => {
			const editorStore = window.wp.data.select('core/block-editor');
			return editorStore.__experimentalGetParsedPattern?.(patternName)?.syncStatus === 'unsynced';
		}, name);
		await page.evaluate(patternName => {
			const store = 'core/block-editor';
			const pattern = window.wp.data.select(store).__experimentalGetParsedPattern(patternName);
			if (pattern.blocks.length !== 1 || pattern.blocks[0].attributes.metadata?.patternName !== patternName) {
				throw Error('Gutenberg did not prepare the single-block unsynced pattern');
			}
			window.wp.data.dispatch(store).insertBlocks(pattern.blocks.map(block => window.wp.blocks.cloneBlock(block)));
		}, name);
		await eventually(() => page.evaluate(name => {
			const find = tree => tree.flatMap(block => [block, ...find(block.innerBlocks ?? [])]);
			return find(window.wp.data.select('core/block-editor').getBlocks())
				.find(block => block.name === name)?.attributes.table_id;
		}, BLOCK), id => Number(id) > 0 && Number(id) !== source.id, 'Unsynced pattern did not clone');
		await save(page);
		const blocks = dtbk(await persistedBlocks(page, POSTS, host.id));
		assert.equal(blocks.length, 1, 'Unsynced host does not contain an owned table');
		const clone = await table(driver, blocks[0].attributes.table_id);
		owner(clone, host.id, blocks[0]);
		scratch.integrity.clone(clone.id, host.id, 'unsynced-copy-' + (index + 1), 'orientation-card');
		await scratch.integrity.verify(clone.id, 'unsynced-copy');
		clones.push(clone);
	}
	assert.notEqual(clones[0].id, clones[1].id);
	assert.equal(new Set([source, ...clones].map(item => item.header.block_table_ref)).size, 3);
	const selected = clones[1];
	const edited = 'Northbank private orientation';
	scratch.integrity.changeText(selected.id, 2, 1, edited);
	const cells = selected.cells.map(item => Number(item.row_id) === 2 && Number(item.column_id) === 1
		? { ...item, content: edited, attributes: { ...item.attributes,
			value: { ...item.attributes.value, indexText: edited } } } : item);
	ok(await api(driver, TABLE + '/' + selected.id, 'POST', { id: selected.id, header: selected.header,
		rows: selected.rows, columns: selected.columns, cells }), 'Update the copied pattern table');
	assert((await table(driver, selected.id)).cells.some(item => item.content === edited), 'Unsynced edit did not persist');
	await scratch.integrity.verify(selected.id, 'unsynced-save');
	for (const prior of [source, clones[0]]) {
		assert.deepEqual((await table(driver, prior.id)).cells, prior.cells, 'Unsynced edit changed another owner');
	}
}

function mixedTable(fixtures, ownerID) {
	const sources = ['stock', 'sessions', 'fees', 'kit-checks'].map(key => fixtures[key]);
	const header = structuredClone(sources[0].header);
	const blockRef = randomUUID().replaceAll('-', '').slice(0, 15);
	Object.assign(header, { post_id: ownerID, block_table_ref: blockRef, table_name: 'Cell integrity matrix' });
	const rows = Array.from({ length: Math.max(...sources.map(table => table.rows.length)) }, (_, index) => ({
		row_id: index + 1, row_ref: 10001 + index, attributes: { rowHeightType: 'Auto', isHeader: index === 0,
			verticalAlignment: 'none' }, classes: '',
	}));
	const columns = [];
	const cells = [];
	for (const source of sources) {
		const byPosition = new Map(source.cells.map(cell => [cell.row_id + '/' + cell.column_id, cell]));
		for (const original of source.columns) {
			const column_id = columns.length + 1;
			columns.push({ ...original, column_id, column_ref: 20000 + column_id });
			for (const { row_id } of rows) {
				const entry = byPosition.get(row_id + '/' + original.column_id);
				cells.push({ ...structuredClone(entry ?? cellData()), row_id, column_id });
			}
		}
	}
	const specimen = cells.find(cell => cell.attributes.value.refs);
	specimen.attributes.value.meta = { provenance: { reviewed: true, revision: 1, labels: ['fixture', 'post'] } };
	return { id: 0, header, rows, columns, cells };
}

async function checkFormattingSave(driver, scratch) {
	const integrity = scratch.integrity;
	const document = await scratch.create();
	const payload = mixedTable(integrity.fixtures, document.id);
	const created = ok(await api(driver, TABLE, 'POST', payload), 'Create integrity matrix');
	payload.id = positiveID(created.id);
	const target = payload.cells.find(cell => cell.attributes.value.meta);
	const typeFormats = new Set(payload.columns.map(({ attributes: { columnDataType: type } }) =>
		type.type + (type.settings?.format ? '/' + type.settings.format : '')));
	assert.deepEqual([...typeFormats].sort(), [
		'checkbox/freeform', 'checkbox/icon', 'checkbox/standard', 'checkbox/toggle',
		'date-time/date', 'date-time/datetime-local', 'date-time/time', 'general', 'link',
		'number/currency', 'number/integer', 'number/number', 'number/percent', 'post/link', 'post/narrow', 'post/wide',
	]);
	integrity.report.formats = [...typeFormats].sort();
	integrity.track(payload.id, document.id, 'typed-save-matrix', payload);
	await integrity.verify(payload.id, 'typed-create');
	const block = { table_id: payload.id, block_table_ref: payload.header.block_table_ref,
		original_post_id: document.id, original_post_type: 'post' };
	ok(await api(driver, POSTS + '/' + document.id, 'POST', { content:
		'<!-- wp:' + BLOCK + ' ' + JSON.stringify(block) + ' /-->' }), 'Attach integrity matrix');
	const update = async (record, label) => ok(await api(driver, TABLE + '/' + payload.id, 'POST', {
		id: payload.id, header: record.header, rows: record.rows, columns: record.columns, cells: record.cells,
	}), label);
	const formatting = structuredClone(payload);
	formatting.header.attributes.showGridLines = false;
	await update(formatting, 'Save unrelated formatting');
	const formatted = await integrity.verify(payload.id, 'format-save');
	assert.equal(formatted.header.attributes.showGridLines, false);
	return { document, payload, target, formatted, update };
}

async function checkCorruption(integrity, matrix) {
	const { payload, target, formatted, update } = matrix;
	// The verified format-save record supplies the rollback. The oracle is
	// still the authored matrix indexed by stable references.
	const row_ref = payload.rows.find(row => row.row_id === target.row_id).row_ref;
	const column_ref = payload.columns.find(column => column.column_id === target.column_id).column_ref;
	const corrupted = structuredClone(formatted);
	const cell = corrupted.cells.find(cell => Number(cell.row_id) === target.row_id &&
		Number(cell.column_id) === target.column_id);
	cell.attributes.value = { indexText: target.attributes.value.indexText };
	await update(corrupted, 'Reproduce indexText-only persistence');
	try {
		const issues = discrepancies({ table_id: payload.id, table: 'typed-save-matrix' },
			payload, await integrity.read(payload.id));
		integrity.report.negative_discrepancies = issues;
		assert(issues.length && issues.every(issue => issue.row_ref === row_ref && issue.column_ref === column_ref &&
			issue.reason === 'missing'), 'Negative check did not isolate the corrupted cell');
		assert.deepEqual(issues.map(issue => issue.path).sort(),
			Object.keys(target.attributes.value).filter(key => key !== 'indexText').map(key => 'attributes.value.' + key).sort());
	} finally {
		await update(formatted, 'Restore deliberately removed attributes');
		await integrity.verify(payload.id, 'negative-repair');
	}
}

async function checkStructuralSave(page, base, integrity, { document, payload }) {
	await editor(page, base, document.id);
	const canvas = await canvasFor(page);
	await cell(canvas, 2, 1).press('Alt+ArrowDown');
	// Gutenberg saves the table entity asynchronously after saving its post.
	// Wait for the actual write to finish, then compare a separate REST read.
	const [response] = await Promise.all([page.waitForResponse(response => {
		const request = response.request();
		const url = new URL(response.url());
		const route = url.searchParams.get('rest_route') || url.pathname;
		return ['POST', 'PUT', 'PATCH'].includes(request.method()) && route.endsWith(TABLE + '/' + payload.id);
	}), save(page)]);
	assert(response.ok(), 'Integrity matrix table save failed');
	assert.equal(await response.finished(), null, 'Table save response did not finish');
	const write = response.request().postDataJSON();
	integrity.report.structural_write = { rows_sent: write?.rows?.length ?? 0,
		cells_sent: write?.cells?.length ?? 0, comparison_discrepancies: write?.rows && write?.cells
			? discrepancies({ table_id: payload.id, table: 'typed-save-matrix' }, payload,
				{ rows: write.rows, columns: payload.columns, cells: write.cells }).length
			: null };
	const moved = await integrity.verify(payload.id, 'structural-save');
	assert.equal(Number(moved.rows.find(row => Number(row.row_id) === 3)?.row_ref), 10002,
		'Integrity matrix row move was not persisted');
}

module.exports = { api, ok, login, editor, scratchPosts, checkEditing, checkBounds, checkSyncedEditing,
	checkUnsyncedEditing, checkOwnershipLifecycle, checkFormattingSave, checkCorruption, checkStructuralSave, refs, cellContent,
	serializedReferences, structureAction };
