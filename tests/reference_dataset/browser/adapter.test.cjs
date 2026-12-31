const assert = require('node:assert/strict');
const test = require('node:test');
const { positiveID, safeURL, grid, expectTextList } = require('./front.cjs');
const { serializedReferences, cellContent, structureAction } = require('./editor.cjs');
const runDOM = process.env.DTBK_BROWSER_DOM === '1' || Boolean(process.env.DTBK_BROWSER_CHANNEL);
const browserOptions = {
	channel: process.env.DTBK_BROWSER_CHANNEL || undefined,
	headless: process.env.DTBK_BROWSER_HEADED !== '1',
};

test('restricts navigation to the configured WordPress origin', () => {
	assert.equal(safeURL('https://fixtures.invalid/wp/', 'wp-login.php'), 'https://fixtures.invalid/wp/wp-login.php');
	assert.throws(() => safeURL('https://fixtures.invalid/wp/', '//other.invalid/wp-login.php'));
	assert.throws(() => safeURL('https://fixtures.invalid/wp/', 'https://u:p@fixtures.invalid/wp/'));
	assert.throws(() => positiveID('12'));
});

test('extracts dynamic and synced references even inside a serialized group', () => {
	const raw = '<!-- wp:group -->\n<div><!-- wp:dynamic-table-blocks/dynamic-table-blocks {"table_id":17,"block_table_ref":"abcdef"} /-->' +
		'\n<!-- wp:block {"ref":42} /--></div>\n<!-- /wp:group -->';
	assert.deepEqual(serializedReferences(raw), [
		{ name: 'dynamic-table-blocks/dynamic-table-blocks', attributes: { table_id: 17, block_table_ref: 'abcdef' } },
		{ name: 'core/block', attributes: { ref: 42 } },
	]);
});

test('checks a cell value by stable coordinates rather than visual position', () => {
	const record = { rows: [{ row_id: 2, row_ref: 31 }], columns: [{ column_id: 1, column_ref: 73 }],
		cells: [{ row_id: 2, column_id: 1, content: 'Northbank' }] };
	assert.equal(cellContent(record, 31, 73), 'Northbank');
	assert.throws(() => cellContent(record, 2, 1));
});

test('browser DOM tracks visible grid changes', { skip: !runDOM }, async () => {
	const { chromium } = require('playwright');
	const browser = await chromium.launch(browserOptions);
	try {
		const page = await browser.newPage();
		await page.setContent('<div id="dtbk-table-12-grid" role="table"><div id="row"><span>Kit</span><span>Deposit</span></div>' +
			'<button onclick="document.querySelectorAll(\'#row span\')[1].remove()">Hide deposit</button></div>');
		await expectTextList(page, '#row span', ['Kit', 'Deposit'], 'Initial DOM');
		await grid(page, 12).getByRole('button', { name: 'Hide deposit' }).click();
		await expectTextList(page, '#row span', ['Kit'], 'Updated DOM');
	} finally {
		await browser.close();
	}
});

test('structure actions use the controlled menu and ignore shortcut text',
	{ skip: !runDOM }, async () => {
		const { chromium } = require('playwright');
		const browser = await chromium.launch(browserOptions);
		try {
			const page = await browser.newPage();
			await page.setContent('<iframe title="Editor canvas"></iframe>');
			const canvas = page.frameLocator('iframe');
			const frame = page.frames()[1];
			await frame.setContent('<button aria-label="Row 1 options" aria-expanded="false">Options</button>');
			const menu = '<div id="row-menu" role="menu" hidden>' +
				'<button role="menuitem">Update Row Height</button>' +
				'<button role="menuitem"><span>Insert Row Below</span><span>Alt + Shift + Down</span></button></div>';
			for (const menuHost of [page, frame]) {
				await menuHost.evaluate(markup => {
					document.body.insertAdjacentHTML('beforeend', markup);
					const menu = document.getElementById('row-menu');
					menu.lastElementChild.onclick = event => {
						event.currentTarget.dataset.clicked = 'true';
						menu.hidden = true;
						const frameDocument = window === parent ? document.querySelector('iframe').contentDocument : document;
						frameDocument.querySelector('button').setAttribute('aria-expanded', 'false');
					};
				}, menu);
				await frame.evaluate(inCanvas => {
					document.querySelector('button').onclick = event => {
						event.currentTarget.setAttribute('aria-controls', 'row-menu');
						event.currentTarget.setAttribute('aria-expanded', 'true');
						const menu = (inCanvas ? document : parent.document).getElementById('row-menu');
						menu.hidden = false;
						requestAnimationFrame(() => menu.firstElementChild.focus());
					};
				}, menuHost === frame);
				await structureAction(page, canvas, 'Row 1 options', 'Insert Row Below');
				const scope = menuHost === frame ? canvas : page;
				assert.equal(await scope.getByRole('menuitem', { name: 'Insert Row Below', exact: true, includeHidden: true }).count(), 0);
				assert.equal(await scope.locator('#row-menu [data-clicked]').textContent(), 'Insert Row BelowAlt + Shift + Down');
				await menuHost.evaluate(() => document.getElementById('row-menu').remove());
				await frame.evaluate(() => document.querySelector('button').removeAttribute('aria-controls'));
			}
		} finally {
			await browser.close();
		}
	});
