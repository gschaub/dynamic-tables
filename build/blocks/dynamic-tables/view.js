import * as __WEBPACK_EXTERNAL_MODULE__wordpress_interactivity_8e89b257__ from "@wordpress/interactivity";
/******/ var __webpack_modules__ = ({

/***/ "@wordpress/interactivity"
/*!*******************************************!*\
  !*** external "@wordpress/interactivity" ***!
  \*******************************************/
(module) {

module.exports = __WEBPACK_EXTERNAL_MODULE__wordpress_interactivity_8e89b257__;

/***/ }

/******/ });
/************************************************************************/
/******/ // The module cache
/******/ const __webpack_module_cache__ = {};
/******/ 
/******/ // The require function
/******/ function __webpack_require__(moduleId) {
/******/ 	// Check if module is in cache
/******/ 	const cachedModule = __webpack_module_cache__[moduleId];
/******/ 	if (cachedModule !== undefined) {
/******/ 		return cachedModule.exports;
/******/ 	}
/******/ 	// Create a new module (and put it into the cache)
/******/ 	const module = __webpack_module_cache__[moduleId] = {
/******/ 		// no module.id needed
/******/ 		// no module.loaded needed
/******/ 		exports: {}
/******/ 	};
/******/ 
/******/ 	// Execute the module function
/******/ 	if (!(moduleId in __webpack_modules__)) {
/******/ 		delete __webpack_module_cache__[moduleId];
/******/ 		const e = new Error("Cannot find module '" + moduleId + "'");
/******/ 		e.code = 'MODULE_NOT_FOUND';
/******/ 		throw e;
/******/ 	}
/******/ 	__webpack_modules__[moduleId](module, module.exports, __webpack_require__);
/******/ 
/******/ 	// Return the exports of the module
/******/ 	return module.exports;
/******/ }
/******/ 
/************************************************************************/
/******/ /* webpack/runtime/make namespace object */
/******/ // define __esModule on exports
/******/ __webpack_require__.r = (exports) => {
/******/ 	Object.defineProperties(exports, { [Symbol.toStringTag]: { value: 'Module' }, __esModule: { value: true } });
/******/ };
/******/ 
/************************************************************************/
let __webpack_exports__ = {};
// This entry needs to be wrapped in an IIFE because it needs to be isolated against other modules in the chunk.
(() => {
/*!*******************************************!*\
  !*** ./src/blocks/dynamic-tables/view.js ***!
  \*******************************************/
__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _wordpress_interactivity__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! @wordpress/interactivity */ "@wordpress/interactivity");

const {
  store,
  getContext,
  withSyncEvent
} = _wordpress_interactivity__WEBPACK_IMPORTED_MODULE_0__;
const getColumnRef = column => String(column?.column_ref ?? column?.column_id ?? '');
const getContextColumnRef = columns => {
  const {
    column,
    cell
  } = getContext();
  if (column) {
    return getColumnRef(column);
  }
  if (!cell) {
    return '';
  }
  const contextColumn = columns.find(currentColumn => String(currentColumn.column_id) === String(cell.column_id));
  return getColumnRef(contextColumn);
};
const getFilterDateTimestamp = value => {
  const date = new Date(`${value}T00:00:00Z`);
  const timestamp = date.getTime();
  return Number.isFinite(timestamp) && date.toISOString().slice(0, 10) === value ? timestamp : NaN;
};
const textCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base'
});
const compareSortValues = (firstValue, secondValue, dataType, direction) => {
  const firstIsEmpty = firstValue === null || firstValue === undefined || String(firstValue).trim() === '';
  const secondIsEmpty = secondValue === null || secondValue === undefined || String(secondValue).trim() === '';
  if (firstIsEmpty || secondIsEmpty) {
    if (firstIsEmpty && secondIsEmpty) {
      return 0;
    }
    return firstIsEmpty ? 1 : -1;
  }
  let comparison;
  switch (dataType) {
    case 'number':
    case 'date-time':
      comparison = Number(firstValue) - Number(secondValue);
      break;
    case 'checkbox':
      comparison = Number(Boolean(firstValue)) - Number(Boolean(secondValue));
      break;
    default:
      comparison = textCollator.compare(String(firstValue), String(secondValue));
      break;
  }
  if (comparison === 0) {
    return 0;
  }
  return direction === 'descending' ? -comparison : comparison;
};
const toggleCurrentColumnSort = direction => {
  const {
    column,
    columnView
  } = getContext();
  if (!column || !columnView) {
    return;
  }
  const currentColumnRef = getColumnRef(column);
  const hiddenColumnRefs = new Set((columnView.hiddenColumnRefs ?? []).map(String));
  if (hiddenColumnRefs.has(currentColumnRef)) {
    return;
  }
  const currentSort = columnView.sort ?? {};
  const isCurrentSort = String(currentSort.columnRef ?? '') === currentColumnRef && currentSort.direction === direction;
  columnView.sort = isCurrentSort ? {
    columnRef: null,
    direction: null
  } : {
    columnRef: currentColumnRef,
    direction
  };
};
const moveCurrentColumn = (columns, targetPosition) => {
  const {
    column,
    columnView
  } = getContext();
  if (!column || !columnView) {
    return;
  }
  const currentColumnRef = getColumnRef(column);
  const order = columns.map(getColumnRef);
  const currentPosition = order.indexOf(currentColumnRef);
  if (currentPosition < 0 || order.length < 2) {
    return;
  }
  const boundedTargetPosition = Math.max(0, Math.min(targetPosition, order.length - 1));
  if (boundedTargetPosition === currentPosition) {
    return;
  }
  order.splice(currentPosition, 1);
  order.splice(boundedTargetPosition, 0, currentColumnRef);
  columnView.order = order;
};
const {
  state
} = store('dtbk-tables', {
  state: {
    get currentTable() {
      const {
        tableId
      } = getContext();
      return state.tables?.[tableId];
    },
    get orderedColumns() {
      const {
        columnView
      } = getContext();
      const columns = state.currentTable?.columns ?? [];
      const columnsByRef = new Map(columns.map(column => [getColumnRef(column), column]));
      const usedColumnRefs = new Set();
      const orderedColumns = [];
      (columnView?.order ?? []).forEach(columnRef => {
        const normalizedColumnRef = String(columnRef);
        const column = columnsByRef.get(normalizedColumnRef);
        if (column && !usedColumnRefs.has(normalizedColumnRef)) {
          orderedColumns.push(column);
          usedColumnRefs.add(normalizedColumnRef);
        }
      });
      columns.forEach(column => {
        const columnRef = getColumnRef(column);
        if (!usedColumnRefs.has(columnRef)) {
          orderedColumns.push(column);
          usedColumnRefs.add(columnRef);
        }
      });
      return orderedColumns;
    },
    get visibleColumns() {
      const {
        columnView
      } = getContext();
      const hiddenColumnRefs = new Set((columnView?.hiddenColumnRefs ?? []).map(String));
      return state.orderedColumns.filter(column => !hiddenColumnRefs.has(getColumnRef(column)));
    },
    get visibleGridTemplateColumns() {
      const gridTracks = state.visibleColumns.map(column => column.view?.grid_track ?? 'auto');
      return gridTracks.join(' ') || 'none';
    },
    get visibleColumnCount() {
      return String(state.visibleColumns.length);
    },
    get currentColumnSortDirection() {
      const {
        columnView
      } = getContext();
      const currentColumnRef = getContextColumnRef(state.currentTable?.columns ?? []);
      const hiddenColumnRefs = new Set((columnView?.hiddenColumnRefs ?? []).map(String));
      const sort = columnView?.sort;
      if (!currentColumnRef || hiddenColumnRefs.has(currentColumnRef) || String(sort?.columnRef ?? '') !== currentColumnRef || !['ascending', 'descending'].includes(sort?.direction)) {
        return 'none';
      }
      return sort.direction;
    },
    get isCurrentColumnSortedAscending() {
      return state.currentColumnSortDirection === 'ascending';
    },
    get isCurrentColumnSortedDescending() {
      return state.currentColumnSortDirection === 'descending';
    },
    get columnFilterType() {
      const {
        column
      } = getContext();
      if (!column) {
        return '';
      }
      const attributes = column.attributes?.columnDataType;
      const dataType = attributes?.type ? attributes : attributes?.columnDataType;
      const type = dataType?.type || 'general';
      if (['general', 'link'].includes(type)) {
        return 'text';
      }
      if (type === 'date-time' && dataType?.settings?.format !== 'time') {
        return 'date';
      }
      return ['number', 'checkbox', 'post'].includes(type) ? type : '';
    },
    get columnFilter() {
      const {
        filterView
      } = getContext();
      const columnRef = getContextColumnRef(state.currentTable?.columns ?? []);
      return filterView?.rules.find(rule => rule.columnRef === columnRef);
    },
    get hasColumnFilter() {
      return Boolean(state.columnFilter);
    },
    get columnFilterSummary() {
      return state.columnFilter?.summary ?? '';
    },
    get hasFilterRules() {
      return Boolean(getContext().filterView?.rules.length);
    },
    get filterDialogTitle() {
      const {
        filterView
      } = getContext();
      return state.filterTitle.replace('%s', () => filterView.draft.columnLabel);
    },
    get filterConditions() {
      const {
        type
      } = getContext().filterView.draft;
      switch (type) {
        case 'text':
          return state.textFilterConditions;
        case 'number':
          return state.numberFilterConditions;
        case 'date':
          return state.dateFilterConditions;
        case 'checkbox':
          return state.selectFilterConditions.filter(option => option.id !== 'not-equal-to');
        case 'post':
          return state.selectFilterConditions;
        default:
          return [];
      }
    },
    get isFilterConditionSelected() {
      const {
        condition,
        filterView
      } = getContext();
      return condition?.id === filterView.draft.condition;
    },
    get selectedFilterCondition() {
      const {
        condition
      } = getContext().filterView.draft;
      return state.filterConditions.find(option => option.id === condition);
    },
    get isPostFilter() {
      return getContext().filterView.draft.type === 'post';
    },
    get filterChoices() {
      const {
        type,
        columnRef
      } = getContext().filterView.draft;
      if (type === 'checkbox') {
        return state.checkboxFilterChoices;
      }
      if (type === 'post') {
        const table = state.currentTable;
        const column = table?.columns.find(item => getColumnRef(item) === columnRef);
        return table?.postFilterChoices?.[column?.column_id] ?? [];
      }
      return [];
    },
    get visibleFilterChoices() {
      const {
        search
      } = getContext().filterView.draft;
      const query = search.trim().toLocaleLowerCase();
      return query ? state.filterChoices.filter(choice => choice.label.toLocaleLowerCase().includes(query)) : state.filterChoices;
    },
    get hasVisibleFilterChoices() {
      return state.visibleFilterChoices.length > 0;
    },
    get isFilterChoiceSelected() {
      const {
        choice,
        filterView
      } = getContext();
      return filterView.draft.selections.includes(choice.id);
    },
    get selectedFilterChoices() {
      const {
        selections
      } = getContext().filterView.draft;
      return state.filterChoices.filter(choice => selections.includes(choice.id));
    },
    get needsFilterChoices() {
      const {
        type
      } = getContext().filterView.draft;
      return state.needsFilterValue && ['checkbox', 'post'].includes(type);
    },
    get needsFilterInput() {
      return state.needsFilterValue && !state.needsFilterChoices;
    },
    get filterValueLabel() {
      const labels = state.filterValueLabels;
      if (!state.needsFilterRangeEnd) {
        return labels.value;
      }
      return state.filterInputType === 'date' ? labels.startDate : labels.minimum;
    },
    get filterRangeEndLabel() {
      const labels = state.filterValueLabels;
      return state.filterInputType === 'date' ? labels.endDate : labels.maximum;
    },
    get filterInputType() {
      const {
        type
      } = getContext().filterView.draft;
      return ['number', 'date'].includes(type) ? type : 'text';
    },
    get filterInputStep() {
      return state.filterInputType === 'number' ? 'any' : null;
    },
    get needsFilterValue() {
      const condition = state.selectedFilterCondition;
      return Boolean(condition) && condition.id !== 'is-empty';
    },
    get needsFilterRangeEnd() {
      return state.selectedFilterCondition?.id === 'between';
    },
    get canSaveColumnFilter() {
      const {
        columnRef,
        type,
        value,
        rangeEnd
      } = getContext().filterView.draft;
      if (!columnRef || !state.selectedFilterCondition) {
        return false;
      }
      if (!state.needsFilterValue) {
        return true;
      }
      if (state.needsFilterChoices) {
        return state.selectedFilterChoices.length > 0;
      }
      if (type === 'text') {
        return value.trim() !== '';
      }
      const toComparable = type === 'date' ? getFilterDateTimestamp : Number;
      const start = toComparable(value);
      if (value === '' || !Number.isFinite(start)) {
        return false;
      }
      const end = toComparable(rangeEnd);
      return !state.needsFilterRangeEnd || rangeEnd !== '' && Number.isFinite(end) && start <= end;
    },
    get hasDraftColumnFilter() {
      const {
        rules,
        draft
      } = getContext().filterView;
      return rules.some(rule => rule.columnRef === draft.columnRef);
    },
    get headerCellHtml() {
      const {
        cell
      } = getContext();
      if (!cell || typeof _wordpress_interactivity__WEBPACK_IMPORTED_MODULE_0__.asDangerousHTML !== 'function') {
        return null;
      }
      const html = cell.header_content_html;
      return typeof html === 'string' ? _wordpress_interactivity__WEBPACK_IMPORTED_MODULE_0__.asDangerousHTML(html) : null;
    },
    get isCurrentColumnHidden() {
      const {
        column,
        columnView
      } = getContext();
      const currentColumnRef = getColumnRef(column);
      return (columnView?.hiddenColumnRefs ?? []).some(columnRef => String(columnRef) === currentColumnRef);
    },
    get isLastVisibleColumn() {
      const {
        column
      } = getContext();
      const visibleColumns = state.visibleColumns;
      return visibleColumns.length === 1 && getColumnRef(visibleColumns[0]) === getColumnRef(column);
    },
    get rowCells() {
      const {
        row
      } = getContext();
      if (!row) {
        return [];
      }
      const rowCellsByColumnId = new Map((state.currentTable?.cells ?? []).filter(cell => cell.row_id === row.row_id).map(cell => [String(cell.column_id), cell]));
      return state.visibleColumns.map(column => rowCellsByColumnId.get(String(column.column_id))).filter(Boolean);
    },
    get currentColumnPosition() {
      const {
        column
      } = getContext();
      const currentColumnRef = getColumnRef(column);
      return state.orderedColumns.findIndex(orderedColumn => getColumnRef(orderedColumn) === currentColumnRef);
    },
    get canMoveColumnUp() {
      return state.currentColumnPosition > 0;
    },
    get canMoveColumnDown() {
      const position = state.currentColumnPosition;
      return position >= 0 && position < state.orderedColumns.length - 1;
    },
    get cellHtml() {
      const {
        cell
      } = getContext();
      if (!cell || typeof _wordpress_interactivity__WEBPACK_IMPORTED_MODULE_0__.asDangerousHTML !== 'function') {
        return null;
      }
      const html = cell.rendered_html;
      return typeof html === 'string' ? _wordpress_interactivity__WEBPACK_IMPORTED_MODULE_0__.asDangerousHTML(html) : null;
    },
    get isCurrentRowBanded() {
      const {
        row
      } = getContext();
      const {
        bandedRows,
        enableHeaderRow
      } = state.currentTable?.header?.attributes ?? {};
      if (!bandedRows || !row) {
        return false;
      }
      const visibleIndex = state.visibleBodyRows.findIndex(visibleRow => visibleRow.row_id === row.row_id);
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
      const {
        columnView
      } = getContext();
      const bodyRows = state.currentTable?.rows?.filter(row => row.attributes?.isHeader !== true) ?? [];
      const sort = columnView?.sort;
      if (!sort?.columnRef || !['ascending', 'descending'].includes(sort.direction)) {
        return bodyRows;
      }
      const sortColumn = state.visibleColumns.find(column => getColumnRef(column) === String(sort.columnRef));
      if (!sortColumn) {
        return bodyRows;
      }
      const cellsByRowId = new Map((state.currentTable?.cells ?? []).filter(cell => String(cell.column_id) === String(sortColumn.column_id)).map(cell => [String(cell.row_id), cell]));
      const dataType = sortColumn.attributes?.columnDataType?.type ?? 'general';
      return bodyRows.map((row, originalPosition) => ({
        originalPosition,
        row,
        sortValue: cellsByRowId.get(String(row.row_id))?.sort_value ?? null
      })).sort((first, second) => {
        const comparison = compareSortValues(first.sortValue, second.sortValue, dataType, sort.direction);
        return comparison || first.originalPosition - second.originalPosition;
      }).map(({
        row
      }) => row);
    }
  },
  actions: {
    openColumnFilter: withSyncEvent(event => {
      const type = state.columnFilterType;
      if (!type) {
        return;
      }
      const {
        column,
        filterView
      } = getContext();
      const existing = state.columnFilter;
      filterView.draft = {
        columnRef: getColumnRef(column),
        columnLabel: column.view.label,
        type,
        condition: existing?.condition ?? '',
        value: existing?.value ?? '',
        rangeEnd: existing?.rangeEnd ?? '',
        selections: [...(existing?.selections ?? [])],
        search: ''
      };
      event.currentTarget.closest('[data-wp-interactive]').querySelector('.grid-control__filter-dialog').showModal();
    }),
    closeColumnFilter: withSyncEvent(event => {
      event.currentTarget.closest('dialog').close();
    }),
    focusFilterToolbar: withSyncEvent(event => {
      event.currentTarget.closest('[data-wp-interactive]').querySelector('.grid-control__filter-trigger').focus();
    }),
    setColumnFilterCondition(event) {
      getContext().filterView.draft.condition = event.target.value;
    },
    setColumnFilterValue(event) {
      getContext().filterView.draft.value = event.target.value;
    },
    setColumnFilterRangeEnd(event) {
      getContext().filterView.draft.rangeEnd = event.target.value;
    },
    setColumnFilterSearch(event) {
      getContext().filterView.draft.search = event.target.value;
    },
    toggleColumnFilterChoice(event) {
      const {
        choice,
        filterView
      } = getContext();
      const selections = new Set(filterView.draft.selections);
      if (event.target.checked) {
        selections.add(choice.id);
      } else {
        selections.delete(choice.id);
      }
      filterView.draft.selections = [...selections];
    },
    saveColumnFilter: withSyncEvent(event => {
      if (!state.canSaveColumnFilter) {
        event.preventDefault();
        return;
      }
      const {
        filterView
      } = getContext();
      const {
        columnRef,
        columnLabel,
        condition,
        type
      } = filterView.draft;
      const value = state.needsFilterInput ? filterView.draft.value : '';
      const rangeEnd = state.needsFilterRangeEnd ? filterView.draft.rangeEnd : '';
      const selectedChoices = state.needsFilterChoices ? state.selectedFilterChoices : [];
      const selections = selectedChoices.map(choice => choice.id);
      let summaryValues = [columnLabel, value, rangeEnd];
      if (selectedChoices.length) {
        const formatter = new Intl.ListFormat(document.documentElement.lang || undefined, {
          type: 'disjunction'
        });
        summaryValues[1] = formatter.format(selectedChoices.map(choice => choice.label));
      }
      if (type === 'date' && value) {
        const formatter = new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
          calendar: 'gregory',
          timeZone: 'UTC',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        });
        summaryValues = [columnLabel, formatter.format(getFilterDateTimestamp(value)), rangeEnd ? formatter.format(getFilterDateTimestamp(rangeEnd)) : ''];
      }
      const summary = state.selectedFilterCondition.summary.replace(/%([1-3])\$s/g, (match, position) => summaryValues[Number(position) - 1]);
      const rule = {
        columnRef,
        condition,
        value,
        rangeEnd,
        selections,
        summary
      };
      const index = filterView.rules.findIndex(item => item.columnRef === columnRef);
      if (index === -1) {
        filterView.rules.push(rule);
      } else {
        filterView.rules.splice(index, 1, rule);
      }
    }),
    removeColumnFilter: withSyncEvent(event => {
      const {
        column,
        filterView
      } = getContext();
      const columnRef = column ? getColumnRef(column) : filterView.draft.columnRef;
      filterView.rules = filterView.rules.filter(rule => rule.columnRef !== columnRef);
      event.currentTarget.closest('dialog')?.close();
    }),
    removeAllColumnFilters() {
      getContext().filterView.rules = [];
    },
    moveColumnToTop() {
      moveCurrentColumn(state.orderedColumns, 0);
    },
    moveColumnUp() {
      moveCurrentColumn(state.orderedColumns, state.currentColumnPosition - 1);
    },
    moveColumnDown() {
      moveCurrentColumn(state.orderedColumns, state.currentColumnPosition + 1);
    },
    moveColumnToBottom() {
      moveCurrentColumn(state.orderedColumns, state.orderedColumns.length - 1);
    },
    toggleColumnHidden(event) {
      const {
        column,
        columnView
      } = getContext();
      if (!column || !columnView) {
        return;
      }
      const checkbox = event.currentTarget;
      if (checkbox.checked && state.isLastVisibleColumn) {
        checkbox.checked = false;
        return;
      }
      const currentColumnRef = getColumnRef(column);
      const hiddenColumnRefs = new Set((columnView.hiddenColumnRefs ?? []).map(String));
      if (checkbox.checked) {
        hiddenColumnRefs.add(currentColumnRef);
      } else {
        hiddenColumnRefs.delete(currentColumnRef);
      }
      if (checkbox.checked && String(columnView.sort?.columnRef ?? '') === currentColumnRef) {
        columnView.sort = {
          columnRef: null,
          direction: null
        };
      }
      columnView.hiddenColumnRefs = state.orderedColumns.map(getColumnRef).filter(columnRef => hiddenColumnRefs.has(columnRef));
    },
    toggleSortAscending() {
      toggleCurrentColumnSort('ascending');
    },
    toggleSortDescending() {
      toggleCurrentColumnSort('descending');
    },
    resetColumnView() {
      const {
        columnView
      } = getContext();
      if (!columnView) {
        return;
      }
      columnView.order = (state.currentTable?.columns ?? []).map(getColumnRef);
      columnView.hiddenColumnRefs = [];
      columnView.sort = {
        columnRef: null,
        direction: null
      };
    }
  }
});
})();


//# sourceMappingURL=view.js.map