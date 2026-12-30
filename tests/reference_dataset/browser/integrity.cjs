const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

function loadExpectations(receipt, python) {
	const command = python || (process.platform === 'win32' ? 'py' : 'python3');
	const args = !python && process.platform === 'win32' ? ['-3'] : [];
	const result = spawnSync(command, [...args, '-B', path.join(__dirname, '../plan.py'), '--receipt', receipt],
		{ encoding: 'utf8', timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
	assert.equal(result.status, 0, 'Could not bind reviewed fixture expectations');
	return JSON.parse(result.stdout);
}

function cellData(content = '') {
	return { content, attributes: { border: false, value: { indexText: content } }, classes: '' };
}

function axes(record, kind) {
	const result = new Map();
	const seen = new Set();
	for (const item of record[kind + 's']) {
		const id = Number(item[kind + '_id']);
		const ref = Number(item[kind + '_ref']);
		assert(Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(ref) && ref > 0 &&
			!result.has(id) && !seen.has(ref), 'Invalid or duplicate ' + kind + ' identity');
		result.set(id, ref);
		seen.add(ref);
	}
	return result;
}

function indexCells(record) {
	const rows = axes(record, 'row');
	const columns = axes(record, 'column');
	const cells = new Map();
	for (const cell of record.cells) {
		const row_ref = rows.get(Number(cell.row_id));
		const column_ref = columns.get(Number(cell.column_id));
		const key = row_ref + '/' + column_ref;
		assert(row_ref && column_ref && !cells.has(key), 'Invalid or duplicate persisted cell coordinate');
		cells.set(key, { row_ref, column_ref, cell });
	}
	return cells;
}

function compare(expected, actual, path, add) {
	if (expected === actual) return;
	if (expected === undefined || actual === undefined) {
		add(path, actual === undefined ? 'missing' : 'unexpected');
		return;
	}
	// PHP's associative JSON decoder serializes an empty map as [].
	if (expected && typeof expected === 'object' && !Array.isArray(expected) &&
		Object.keys(expected).length === 0 && Array.isArray(actual) && actual.length === 0) return;
	if (expected === null || actual === null || typeof expected !== typeof actual ||
		Array.isArray(expected) !== Array.isArray(actual)) {
		add(path, 'type');
		return;
	}
	if (typeof expected !== 'object') {
		add(path, 'changed');
		return;
	}
	const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
	for (const key of keys) {
		compare(Object.hasOwn(expected, key) ? expected[key] : undefined,
			Object.hasOwn(actual, key) ? actual[key] : undefined,
			Array.isArray(expected) ? path + '[' + key + ']' : path + '.' + key, add);
	}
}

function discrepancies(identity, expected, actual) {
	const issues = [];
	const report = (path, reason, coordinate = {}) => issues.push({
		...identity, row_ref: coordinate.row_ref ?? null, column_ref: coordinate.column_ref ?? null, path, reason,
	});
	if (!actual) {
		report('table', 'missing');
		return issues;
	}
	let observed;
	try {
		observed = indexCells(actual);
	} catch (error) {
		if (error.name !== 'AssertionError' && error.name !== 'TypeError') throw error;
		report('cells', 'invalid-grid');
		return issues;
	}
	const planned = indexCells(expected);
	const expectedTypes = new Map(expected.columns.map(column =>
		[Number(column.column_ref), column.attributes?.columnDataType]));
	const actualTypes = new Map(actual.columns.map(column =>
		[Number(column.column_ref), column.attributes?.columnDataType]));
	for (const [column_ref, type] of expectedTypes) {
		compare(type, actualTypes.get(column_ref), 'column.attributes.columnDataType',
			(path, reason) => report(path, reason, { column_ref }));
	}
	for (const key of new Set([...planned.keys(), ...observed.keys()])) {
		const reference = planned.get(key) ?? observed.get(key);
		const before = planned.get(key)?.cell;
		const after = observed.get(key)?.cell;
		if (!before || !after) {
			report('cell', after ? 'unexpected' : 'missing', reference);
			continue;
		}
		for (const field of ['content', 'attributes', 'classes']) {
			compare(before[field], after[field], field, (path, reason) => report(path, reason, reference));
		}
	}
	return issues;
}

function editorTable(record, rows, columns, expectedContent = {}) {
	// Bind generated references only. All cell data, coordinates and dimensions
	// come from the test action and the reviewed default-cell contract.
	const rowRefs = axes(record, 'row');
	const columnRefs = axes(record, 'column');
	assert.equal(rowRefs.size, rows, 'Editor-generated row count changed');
	assert.equal(columnRefs.size, columns, 'Editor-generated column count changed');
	return {
		rows: Array.from({ length: rows }, (_, index) => ({
			row_id: index + 1, row_ref: rowRefs.get(index + 1),
		})),
		columns: Array.from({ length: columns }, (_, index) => ({
			column_id: index + 1, column_ref: columnRefs.get(index + 1),
			attributes: { columnDataType: { type: 'general' } },
		})),
		cells: Array.from({ length: rows * columns }, (_, index) => {
			const row_id = Math.floor(index / columns) + 1;
			const column_id = index % columns + 1;
			return { row_id, column_id, ...cellData(expectedContent[row_id + '/' + column_id]) };
		}),
	};
}

class IntegrityMismatch extends Error {}

class Integrity {
	constructor(fixtures, read, report) {
		this.read = read;
		this.report = report;
		this.fixtures = fixtures;
		this.tables = new Map();
		for (const [key, record] of Object.entries(fixtures)) {
			this.track(record.id, record.header.post_id, key, record, true);
		}
	}

	track(id, owner, key, expected, seeded = false) {
		assert(!this.tables.has(id), 'Table already has an integrity expectation');
		this.tables.set(id, { owner, key, expected: structuredClone(expected), seeded, deleted: false });
	}

	clone(id, owner, key, source) {
		this.track(id, owner, key, this.fixtureOrScratch(source));
	}

	fixtureOrScratch(source) {
		return typeof source === 'string' ? this.fixtures[source] : this.tables.get(source).expected;
	}

	replaceScratchExpectation(id, expected) {
		const table = this.tables.get(id);
		assert(!table.seeded && !table.deleted);
		table.expected = structuredClone(expected);
	}

	changeText(id, row_id, column_id, text) {
		const table = this.tables.get(id);
		assert(!table.seeded);
		const cell = table.expected.cells.find(cell => Number(cell.row_id) === row_id &&
			Number(cell.column_id) === column_id);
		assert(cell, 'Intentional edit does not identify an expected cell');
		cell.content = text;
		cell.attributes.value.indexText = text;
	}

	async verify(id, checkpoint) {
		const item = this.tables.get(id);
		if (!item) {
			this.fail([{ table_id: id, table: 'untracked-scratch', row_ref: null, column_ref: null,
				path: 'table', reason: 'unexpected' }], checkpoint);
		}
		const actual = await this.read(id);
		const issues = discrepancies({ table_id: id, table: item.key }, item.expected, actual);
		if (actual && Number(actual.header?.post_id) !== Number(item.owner)) {
			issues.push({ table_id: id, table: item.key, row_ref: null, column_ref: null,
				path: 'header.post_id', reason: 'changed' });
		}
		if (issues.length) this.fail(issues, checkpoint);
		this.report.tables_checked++;
		this.report.cells_checked += item.expected.cells.length;
		return actual;
	}

	fail(issues, checkpoint) {
		this.report.discrepancies.push(...issues.map(issue => ({ ...issue, checkpoint })));
		throw new IntegrityMismatch('Persisted cell integrity failed');
	}

	async verifyAll(checkpoint, seededOnly = false) {
		const failures = [];
		for (const [id, item] of this.tables) {
			if (item.deleted || (seededOnly && !item.seeded)) continue;
			try {
				await this.verify(id, checkpoint);
			} catch (error) {
				failures.push(error);
			}
		}
		if (failures.length) throw failures.find(error => !(error instanceof IntegrityMismatch)) || failures[0];
	}

	deleted(id) {
		this.tables.get(id).deleted = true;
	}
}

module.exports = { cellData, discrepancies, editorTable, Integrity, IntegrityMismatch, loadExpectations };
