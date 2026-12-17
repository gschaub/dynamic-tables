import * as interactivity from '@wordpress/interactivity';

const { store, getContext } = interactivity;

const { state } = store('dtbk-tables', {
	state: {
		get currentTable() {
			const { tableId } = getContext();
			return state.tables?.[tableId];
		},
		get headerRows() {
			return state.currentTable?.rows?.filter(row => row.attributes?.isHeader === true) ?? [];
		},
		get bodyRows() {
			return state.currentTable?.rows?.filter(row => row.attributes?.isHeader !== true) ?? [];
		},
		get rowCells() {
			const { row } = getContext();
			if (!row) {
				return [];
			}

			return state.currentTable?.cells?.filter(cell => cell.row_id === row.row_id) ?? [];
		},
		get cellHtml() {
			const { cell } = getContext();
			if (!cell || typeof interactivity.asDangerousHTML !== 'function') {
				return null;
			}

			const html = state.rowCells.find(item => item.column_id === cell.column_id)?.rendered_html;
			return typeof html === 'string' ? interactivity.asDangerousHTML(html) : null;
		},
		get isCurrentRowBanded() {
			const { row } = getContext();
			const { bandedRows, enableHeaderRow } = state.currentTable?.header?.attributes ?? {};

			if (!bandedRows || !row) {
				return false;
			}

			const visibleIndex = state.visibleBodyRows.findIndex(
				visibleRow => visibleRow.row_id === row.row_id
			);

			if (visibleIndex < 0) {
				return false;
			}

			const bandedRowOffset = enableHeaderRow ? 1 : 0;
			const renderedRowNumber = visibleIndex + 1 + bandedRowOffset;

			if (bandedRowOffset === 0) {
				return renderedRowNumber % 2 === 0;
			}

			return renderedRowNumber > 1 && (renderedRowNumber + bandedRowOffset) % 2 === 0;
		},
		get visibleBodyRows() {
			// Apply the current filtering and sorting here.
			return state.currentTable?.rows?.filter(row => row.attributes?.isHeader !== true) ?? [];
		},
	},
	actions: {
		toggleTest: () => {
			const context = getContext();
			context.test = !context.test;
			context.buttonLabel = context.test ? context.buttonLabels.on : context.buttonLabels.off;
		},
	},
});
