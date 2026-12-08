import { createRoot } from '@wordpress/element';
import { pages } from './pages';

/**
 * Mount the admin page identified by the PHP root element.
 *
 * @since 2.0.1
 *
 * @param {HTMLElement} root Admin app mount point.
 */
export function bootstrap(root) {
	const pageId = root.dataset.page;
	const PageComponent = pages[pageId];

	if (PageComponent) {
		// createRoot(root).render(<PageComponent />);
		const pageData = JSON.parse(root.dataset.pageData || '{}');
		createRoot(root).render(<PageComponent pageData={pageData} />);
	}
}
