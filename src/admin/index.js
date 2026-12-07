import domReady from '@wordpress/dom-ready';
import { bootstrap } from './bootstrap';

domReady(() => {
	const root = document.getElementById('dtbk-admin-root');

	if (root) {
		bootstrap(root);
	}
});
