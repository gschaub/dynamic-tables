import { Page } from '@wordpress/admin-ui';

export default function AdminPage({ children, ...props }) {
	return <Page {...props}>{children}</Page>;
}
