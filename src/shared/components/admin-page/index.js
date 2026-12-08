/* External dependencies */
import { Page } from '@wordpress/admin-ui';
import { NoticeList } from '@wordpress/components';
import { useDispatch, useSelect } from '@wordpress/data';
import { store as noticeStore } from '@wordpress/notices';
import clsx from 'clsx';

/* Internal dependencies */
import './admin-page.scss';

const Notices = ({ additionalNotices = [] }) => {
	const { removeNotice } = useDispatch(noticeStore);
	const storedNotices = useSelect(select => select(noticeStore).getNotices(), []);
	const notices = [...storedNotices, ...additionalNotices];

	if (notices.length === 0) {
		return null;
	}

	return <NoticeList notices={notices} onRemove={removeNotice} />;
};

/**
 * Render an admin screen with a shared notice list above its content.
 *
 * @since 2.0.1
 *
 * @param {Object}          props             Page properties.
 * @param {React.ReactNode} props.children    Screen content.
 * @param {string}          [props.className] Additional screen class.
 * @param {Array}           [props.notices]   Notices derived from screen state.
 */
export default function AdminPage({ children, className, notices, ...props }) {
	return (
		<Page {...props} className={clsx('dtbk-admin-page', className)}>
			<Notices additionalNotices={notices} />
			{children}
		</Page>
	);
}
