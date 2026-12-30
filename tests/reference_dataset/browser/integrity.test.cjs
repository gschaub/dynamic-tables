const assert = require('node:assert/strict');
const test = require('node:test');
const { cellData, discrepancies, Integrity, IntegrityMismatch } = require('./integrity.cjs');

const identity = { table_id: 9, table: 'example' };
function fixture() {
	return {
		id: 9, header: { post_id: 17 },
		rows: [{ row_id: 1, row_ref: 81 }, { row_id: 2, row_ref: 82 }],
		columns: [{ column_id: 1, column_ref: 31 }],
		cells: [
			{ row_id: 1, column_id: 1, content: '<a href="?p=7">Guide</a>', attributes: {
				border: false, value: { indexText: 'Guide', canonical: { postId: 7, postType: 'post' },
					options: { newTab: false }, refs: [{ postId: 7 }], meta: { review: { active: true } } },
			} },
			{ row_id: 2, column_id: 1, ...cellData() },
		],
	};
}

test('catches indexText-only loss without using the unchanged rendered content', () => {
	const expected = fixture();
	const actual = structuredClone(expected);
	actual.cells[0].attributes.value = { indexText: 'Guide' };
	const issues = discrepancies(identity, expected, actual);
	assert.deepEqual(issues.map(issue => issue.path).sort(), [
		'attributes.value.canonical', 'attributes.value.meta', 'attributes.value.options', 'attributes.value.refs',
	]);
	assert(issues.every(issue => issue.row_ref === 81 && issue.column_ref === 31 && issue.reason === 'missing'));
});

test('distinguishes missing cells, legitimate empty strings, extra keys and nested type drift by stable references', () => {
	const expected = fixture();
	const actual = structuredClone(expected);
	for (const row of actual.rows) row.row_id = 3 - row.row_id;
	for (const cell of actual.cells) cell.row_id = 3 - cell.row_id;
	assert.deepEqual(discrepancies(identity, expected, actual), []);
	actual.cells[0].attributes.value.refs[0].postId = '7';
	actual.cells[0].attributes.value.options.unexpected = true;
	actual.cells.pop();
	const issues = discrepancies(identity, expected, actual);
	assert.deepEqual(issues.map(({ row_ref, path, reason }) => [row_ref, path, reason]), [
		[81, 'attributes.value.options.unexpected', 'unexpected'],
		[81, 'attributes.value.refs[0].postId', 'type'],
		[82, 'cell', 'missing'],
	]);
});

test('a final reread detects a mutation made after initial verification', async () => {
	const expected = fixture();
	const actual = structuredClone(expected);
	const report = { discrepancies: [], tables_checked: 0, cells_checked: 0 };
	const integrity = new Integrity({ example: expected }, async () => actual, report);
	await integrity.verifyAll('before-functional', true);
	actual.cells[1].content = 'Unplanned overwrite';
	await assert.rejects(integrity.verifyAll('before-cleanup'), IntegrityMismatch);
	assert.deepEqual(report.discrepancies, [{ ...identity, row_ref: 82, column_ref: 31,
		path: 'content', reason: 'changed', checkpoint: 'before-cleanup' }]);
});
