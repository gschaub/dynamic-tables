/* External dependencies */
import { DataForm } from '@wordpress/dataviews/wp';
import { Stack, Text, Spinner } from '@wordpress/ui';
import { Button, NoticeList } from '@wordpress/components';
import { useDispatch, useSelect } from '@wordpress/data';
import { store as noticeStore } from '@wordpress/notices';
import { __ } from '@wordpress/i18n';

/* Internal dependencies */
import AdminPage from '../../shared/components/admin-page';
import useSettings from './hooks';
import pluginIcon from '../../../assets/icons/icon.svg';
import './index.scss';

const Notices = () => {
	const { removeNotice } = useDispatch(noticeStore);
	const notices = useSelect(select => select(noticeStore).getNotices(), []);

	if (notices.length === 0) {
		return null;
	}

	return <NoticeList notices={notices} onRemove={removeNotice} />;
};

const SaveButton = ({ onClick }) => {
	return (
		<div>
			<Button variant="primary" onClick={onClick} __next40pxDefaultSize>
				{__('Save Changes', 'dynamic-table-blocks')}
			</Button>
		</div>
	);
};

/**
 * Render Main Administrative Page
 *
 * @since 2.1.0
 */
export default function AdminMain() {
	const [pageSettings, setPageSettings, saveSettings, isLoading] = useSettings();

	const fields = [
		{
			id: 'keep_tables_on_uninstall',
			label: __('Do you want to keep table data when plugin is removed?', 'dynamic-table-blocks'),
			type: 'boolean',
			// Edit: 'toggle',
		},
		{
			id: 'cron_enabled',
			label: __('Enable background maintenance?', 'dynamic-table-blocks'),
			type: 'boolean',
			Edit: 'toggle',
		},
		{
			id: 'enable_block_defaults',
			label: __('Enable default Dynamic Tables block styles?', 'dynamic-table-blocks'),
			type: 'boolean',
			Edit: 'toggle',
		},
	];

	const form = {
		fields: [
			{
				id: 'settings',
				label: __('Settings', 'dynamic-table-blocks'),
				children: ['keep_tables_on_uninstall', 'cron_enabled', 'enable_block_defaults'],
				layout: { type: 'card', isCollapsible: false },
			},
		],
	};

	return (
		<AdminPage
			className="dtbk-admin-page"
			title={<Text variant="heading-2xl">Dynamic Tables</Text>}
			visual={<img className="dtbk-admin-icon" src={pluginIcon} alt="" />}
			headingLevel="1"
			hasPadding
		>
			<Notices />
			<div className="dtbk-admin-intro">
				<p>
					Welcome to the <strong>Dynamic Tables</strong> block plugin. We take a different approach
					to displaying and formatting table data that other plugins we&apos;ve seen to address
					challenges we have experienced with other plugins. Dynamic tables directly helps with:
				</p>
				<ul className="ul-disc">
					<li>
						Responsive table formatting - Table columns can shrink and grow as the browers window
						size changes and the table will not become malformed
					</li>
					<li>
						Tables can be limited to a specific size with optionally available to support
						readability
					</li>
					<li>The first table row can optionionally be configured as a heading</li>
					<li>
						Highly granular support for formats including row banding, alignment and font support,
						and other tools support your presentational goals
					</li>
					<li>
						A data centric approach that standardizes layouts for each column and its related
						content type: Numbers can includes include currency, number of decimal points, etc.
						Date/Time can be date, time, date/time.
					</li>
				</ul>
				<p>
					This plugin is <strong>free</strong> to use. A premium version is planned.
				</p>
			</div>
			<Stack direction="column" gap="lg">
				{isLoading && (
					<>
						<Spinner color="currentColor" />
						<span>Loading…</span>
					</>
				)}
				{!isLoading && pageSettings !== null && (
					<>
						<DataForm
							data={pageSettings}
							fields={fields}
							form={form}
							onChange={edits => setPageSettings(current => ({ ...current, ...edits }))}
						/>
						<SaveButton onClick={saveSettings} />
					</>
				)}
			</Stack>
		</AdminPage>
	);
}
