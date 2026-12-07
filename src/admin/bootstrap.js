import { createRoot } from '@wordpress/element';
import { pages } from './pages';

export function bootstrap(root) {
	const pageId = root.dataset.page;
	const PageComponent = pages[pageId];

	if (PageComponent) {
		createRoot(root).render(<PageComponent />);
	}
}
