const assert = require('node:assert/strict');

function grid(page, id) {
	return page.locator('#dtbk-table-' + positiveID(id) + '-grid');
}

function positiveID(id) {
	assert(Number.isSafeInteger(id) && id > 0, 'Invalid receipt ID');
	return id;
}

function safeURL(base, value) {
	const url = new URL(value, base);
	assert(['http:', 'https:'].includes(url.protocol) && url.origin === new URL(base).origin &&
		!url.username && !url.password, 'URL is outside the approved WordPress origin');
	return url.href;
}

async function gotoFixture(page, receipt, key) {
	const document = receipt.documents[key];
	assert(document && document.link, 'Fixture has no published link: ' + key);
	const response = await page.goto(safeURL(receipt.identity.url, document.link));
	assert.equal(response.status(), 200, 'Fixture page did not render: ' + key);
}

function rows(table) {
	return table.locator('.grid-control__body-row');
}

function bodyCell(table, rowIndex, columnIndex) {
	return rows(table).nth(rowIndex).locator(':scope > .grid-control__cell-host').nth(columnIndex);
}

function headerLabels(table) {
	return table.locator('.grid-control__header-cell-label');
}

async function expectTextList(page, selector, expected, label) {
	try {
		await page.waitForFunction(({ selector, expected }) => {
			const found = [...document.querySelectorAll(selector)].map(node => node.textContent.trim());
			return JSON.stringify(found) === JSON.stringify(expected);
		}, { selector, expected }, { timeout: 8000 });
	} catch (error) {
		if (error.name !== 'TimeoutError') throw error;
		assert.deepEqual((await page.locator(selector).allTextContents()).map(node => node.trim()), expected, label);
	}
}

async function openColumn(scope, label) {
	const preferences = scope.getByRole('button', { name: 'View preferences', exact: true });
	const menu = scope.getByRole('list', { name: 'Columns', exact: true });
	if (!await menu.isVisible()) await preferences.click();
	const trigger = menu.getByRole('button', { name: label, exact: true });
	const submenu = scope.locator('.grid-control__column-submenu[aria-label="Options for ' + label + '"]');
	if (!await submenu.isVisible()) await trigger.click();
	await submenu.waitFor({ state: 'visible' });
	return submenu;
}

async function resetColumnView(scope) {
	const menu = scope.getByRole('list', { name: 'Columns', exact: true });
	if (!await menu.isVisible()) await scope.getByRole('button', { name: 'View preferences', exact: true }).click();
	const submenu = scope.locator('.grid-control__column-submenu:popover-open');
	if (await submenu.isVisible()) await submenu.locator('.grid-control__popover-close').click();
	await scope.locator('[data-dtbk-column-action="reset"]').click();
}

async function checkStock(page, receipt, catalog) {
	await gotoFixture(page, receipt, 'stock-room');
	const id = positiveID(receipt.tables.stock.id);
	const table = grid(page, id);
	const prefix = '#dtbk-table-' + id + '-grid';
	const scope = page.locator('[data-wp-interactive="dtbk-tables"]').filter({ has: table });
	const spec = catalog.tables.find(table => table.key === 'stock');
	const original = spec.rows.map(row => row.values[0]);
	const labels = spec.columns.map(column => column.label);
	const firstBodyCell = prefix + ' .grid-control__body-row > .grid-control__cell-host:first-of-type';
	const header = prefix + ' .grid-control__header-cell-label';
	await expectTextList(page, header, labels, 'Original stock headers');
	await expectTextList(page, firstBodyCell, original, 'Original stock rows');
	for (const direction of ['ascending', 'descending']) {
		const submenu = await openColumn(scope, 'Available');
		await submenu.getByRole('button', { name: 'Sort ' + direction, exact: true }).click();
		const names = catalog.expected.sort[direction].map(key => spec.rows.find(row => row.key === key).values[0]);
		await expectTextList(page, firstBodyCell, names, 'Stock ' + direction + ' including ties and blank last');
	}
	let submenu = await openColumn(scope, 'Available');
	await submenu.getByRole('checkbox', { name: 'Hide column' }).check();
	await expectTextList(page, header, labels.filter(label => label !== 'Available'), 'Hide column');
	await expectTextList(page, firstBodyCell, original, 'Hiding sorted column clears the sort');
	submenu = await openColumn(scope, 'Deposit');
	await submenu.locator('[data-dtbk-column-action="move-to-top"]').click();
	await expectTextList(page, header, ['Deposit', ...labels.filter(label => !['Available', 'Deposit'].includes(label))],
		'Deposit moved without changing row order');
	assert.match(await bodyCell(table, 0, 0).innerText(), /\$25\.00/, 'Moved column preserves cell alignment');
	await resetColumnView(scope);
	await expectTextList(page, header, labels, 'Reset stock headers');
	await page.reload();
	await expectTextList(page, header, labels, 'Column state does not alter the stored view');
	assert.equal(await scope.getByRole('button', { name: 'Filter results' }).count(), 0);
}

async function checkFormats(page, receipt, catalog) {
	await gotoFixture(page, receipt, 'forms-and-fees');
	const fees = grid(page, receipt.tables.fees.id);
	const checks = grid(page, receipt.tables['kit-checks'].id);
	await headerLabels(checks).first().waitFor();
	for (const entry of catalog.expected.numeric_render.filter(item => item.table === 'fees' && item.column !== 'share')) {
		const spec = catalog.tables.find(table => table.key === entry.table);
		const row = spec.rows.findIndex(item => item.key === entry.row);
		const column = spec.columns.findIndex(item => item.key === entry.column);
		assert.equal((await bodyCell(fees, row, column).innerText()).trim(), entry.text, 'Numeric format ' + entry.row);
	}
	assert.equal(await bodyCell(checks, 2, 4).locator('input, [role="checkbox"], button').count(), 0,
		'Unset hide-if-empty checkbox has no control');
	assert.equal(await bodyCell(checks, 0, 4).getByRole('button', { name: 'Checked', exact: true }).count(), 1);
	assert.equal(await bodyCell(checks, 1, 4).getByRole('button', { name: 'Unchecked', exact: true }).count(), 1);
	assert.equal(await bodyCell(checks, 0, 2).getByRole('switch').getAttribute('aria-checked'), 'true');
	const unchangedHeaders = await headerLabels(checks).allTextContents();
	const scope = page.locator('[data-wp-interactive="dtbk-tables"]').filter({ has: fees });
	const menu = await openColumn(scope, 'Deposit USD');
	await menu.getByRole('checkbox', { name: 'Hide column' }).check();
	assert.deepEqual(await headerLabels(checks).allTextContents(), unchangedHeaders, 'Other table view is independent');
	await resetColumnView(scope);
	const supplies = page.locator('ul.dtbk-table-list > li');
	const closing = page.locator('ol.dtbk-table-list > li');
	assert.deepEqual((await supplies.allTextContents()).map(value => value.trim()),
		['Safety glasses', 'Measuring tape', 'Pencil and notepad']);
	assert.equal(await closing.count(), 3);
	assert.match(await closing.first().textContent(), /Count the accessories/);
	assert.match(await closing.last().textContent(), /Sign the shift log/);

	await gotoFixture(page, receipt, 'workshop-calendar');
	const sessions = grid(page, receipt.tables.sessions.id);
	await rows(sessions).first().waitFor();
	assert.match(await bodyCell(sessions, 0, 1).innerText(), /12:00 am/i);
	assert.match(await bodyCell(sessions, 0, 2).innerText(), /2\/29\/2028/);
	assert.equal((await bodyCell(sessions, 2, 2).innerText()).trim(), '');
	const link = bodyCell(sessions, 0, 3).getByRole('link', { name: 'Read booking instructions' });
	assert.equal(await link.getAttribute('target'), '_blank');
	assert.match(await link.getAttribute('rel'), /\bnoopener\b/);
	safeURL(receipt.identity.url, await link.getAttribute('href'));
	assert.equal(await bodyCell(sessions, 2, 3).getByRole('link').count(), 0, 'Label-only entry is plain text');
	assert.match(await bodyCell(sessions, 0, 4).locator('.dtbk-post-content--narrow').innerText(), /Tool care at Northbank/);
	assert.match(await bodyCell(sessions, 0, 5).locator('.dtbk-post-content--wide').innerText(), /Borrowing and returning tools/);
	const scope2 = page.locator('[data-wp-interactive="dtbk-tables"]').filter({ has: sessions });
	assert.equal(await scope2.getByRole('button', { name: 'View preferences' }).count(), 0);
}

async function checkPercent(page, receipt, catalog) {
	await gotoFixture(page, receipt, 'forms-and-fees');
	const fees = grid(page, receipt.tables.fees.id);
	const entry = catalog.expected.numeric_render.find(item => item.table === 'fees' && item.column === 'share');
	const spec = catalog.tables.find(table => table.key === entry.table);
	const row = spec.rows.findIndex(item => item.key === entry.row);
	const column = spec.columns.findIndex(item => item.key === entry.column);
	assert.equal((await bodyCell(fees, row, column).innerText()).trim(), entry.text, 'Fractional percent display');
}

async function checkLastColumn(page, receipt, catalog) {
	await gotoFixture(page, receipt, 'stock-room');
	const table = grid(page, receipt.tables.stock.id);
	const scope = page.locator('[data-wp-interactive="dtbk-tables"]').filter({ has: table });
	const labels = catalog.tables.find(item => item.key === 'stock').columns.map(column => column.label);
	try {
		for (const label of labels) {
			const submenu = await openColumn(scope, label);
			const control = submenu.getByRole('checkbox', { name: 'Hide column' });
			if (await control.isEnabled()) await control.click();
		}
		const header = '#dtbk-table-' + receipt.tables.stock.id + '-grid .grid-control__header-cell-label';
		await expectTextList(page, header, [labels.at(-1)], 'Last column must remain visible');
		const last = (await openColumn(scope, labels.at(-1))).getByRole('checkbox', { name: 'Hide column' });
		assert(await last.isDisabled(), 'The last visible column cannot be hidden');
		const hidden = (await openColumn(scope, labels[0])).getByRole('checkbox', { name: 'Hide column' });
		await hidden.uncheck();
		await expectTextList(page, header, [labels[0], labels.at(-1)], 'A hidden column can be restored');
		await openColumn(scope, labels.at(-1));
		await last.check();
		await expectTextList(page, header, [labels[0]], 'The previous last column can now be hidden');
	} finally {
		await resetColumnView(scope);
	}
}

async function checkResponsive(page, receipt) {
	await page.setViewportSize({ width: 390, height: 844 });
	await gotoFixture(page, receipt, 'stock-room');
	const stock = grid(page, receipt.tables.stock.id);
	await rows(stock).first().waitFor();
	const result = await stock.evaluate(node => {
		const scroller = node.closest('.grid-scroller');
		return { width: scroller.clientWidth, scrollWidth: scroller.scrollWidth,
			viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth };
	});
	assert(result.width > 0 && result.scrollWidth >= result.width, 'Table keeps a usable narrow scroll container');
	assert(result.document <= result.viewport + 1, 'The table must not overflow the whole mobile document');
	assert.equal(await rows(stock).count(), 6);
}

async function checkSyncedView(page, receipt) {
	const id = receipt.tables['closing-reminder'].id;
	for (const key of ['workshop-calendar', 'tool-care']) {
		await gotoFixture(page, receipt, key);
		assert.match(await grid(page, id).innerText(), /Switch off the bench lights/);
	}
}

module.exports = { positiveID, safeURL, gotoFixture, grid, expectTextList,
	checkStock, checkFormats, checkPercent, checkLastColumn, checkResponsive, checkSyncedView };
