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
  getContext
} = _wordpress_interactivity__WEBPACK_IMPORTED_MODULE_0__;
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
    get headerRows() {
      return state.currentTable?.rows?.filter(row => row.attributes?.isHeader === true) ?? [];
    },
    get bodyRows() {
      return state.currentTable?.rows?.filter(row => row.attributes?.isHeader !== true) ?? [];
    },
    get rowCells() {
      const {
        row
      } = getContext();
      if (!row) {
        return [];
      }
      return state.currentTable?.cells?.filter(cell => cell.row_id === row.row_id) ?? [];
    },
    get cellHtml() {
      const {
        cell
      } = getContext();
      if (!cell || typeof _wordpress_interactivity__WEBPACK_IMPORTED_MODULE_0__.asDangerousHTML !== 'function') {
        return null;
      }
      const html = state.rowCells.find(item => item.column_id === cell.column_id)?.rendered_html;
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
      // Apply the current filtering and sorting here.
      return state.currentTable?.rows?.filter(row => row.attributes?.isHeader !== true) ?? [];
    }
  },
  actions: {
    toggleTest: () => {
      const context = getContext();
      context.test = !context.test;
      context.buttonLabel = context.test ? context.buttonLabels.on : context.buttonLabels.off;
    }
  }
});
})();


//# sourceMappingURL=view.js.map