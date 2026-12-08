/* External dependencies */
import { DataForm } from '@wordpress/dataviews/wp';
import { Stack, Text, Spinner } from '@wordpress/ui';
import { Button } from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';

/* Internal dependencies */
import AdminPage from '../../shared/components/admin-page';
import useSettings from './hooks';
import pluginIcon from '../../../assets/icons/icon.svg';
import './index.scss';

const SaveButton = ({ onClick, isSaving }) => {
	return (
		<div>
			<Button
				variant="primary"
				onClick={onClick}
				disabled={isSaving}
				isBusy={isSaving}
				__next40pxDefaultSize
			>
				{isSaving
					? __('Saving…', 'dynamic-table-blocks')
					: __('Save Changes', 'dynamic-table-blocks')}
			</Button>
		</div>
	);
};

/**
 * Render Main Administrative Page
 *
 * @since 2.0.1
 *
 * @param {Object} props            Page properties.
 * @param {Object} [props.pageData] Initial public data from the PHP mount.
 */
// export default function AdminMain() {
export default function AdminMain({ pageData = {} }) {
	const [pageSettings, setPageSettings, saveSettings, isLoading, isSaving] = useSettings();
	// const nextScheduled = document.getElementById('dtbk-admin-root')?.dataset.nextScheduled;
	const { nextScheduled } = pageData;
	const retentionNotices = [];

	if (pageSettings?.keep_tables_on_uninstall === false) {
		retentionNotices.push({
			id: 'dtbk-data-retention-warning',
			status: 'warning',
			content: __(
				'When data retention is off, deleting Dynamic Tables from the Plugins screen permanently deletes table data and breaks existing Dynamic Table blocks.',
				'dynamic-table-blocks'
			),
			isDismissible: false,
		});
	}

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
			description: (
				<>
					{__(
						'If your host disables WP-Cron, configure a real cron job to call wp-cron.php or disable this option.',
						'dynamic-table-blocks'
					)}
					<br />
					{sprintf(
						/* translators: %s: Next scheduled maintenance run or a message if none is scheduled. */
						__('Next scheduled run: %s', 'dynamic-table-blocks'),
						nextScheduled || __('Not currently scheduled.', 'dynamic-table-blocks')
					)}
				</>
			),
			type: 'boolean',
			Edit: 'toggle',
		},
		{
			id: 'enable_block_defaults',
			label: __('Enable default Dynamic Tables block styles?', 'dynamic-table-blocks'),
			description: __(
				'Apply the default link colors, link states, keyboard focus indicator, and medium font size. Theme, Site Editor, and individual block styles can override these defaults.',
				'dynamic-table-blocks'
			),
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
			className="dtbk-admin-main"
			notices={retentionNotices}
			title={<Text variant="heading-2xl">Dynamic Tables</Text>}
			visual={<img className="dtbk-admin-icon" src={pluginIcon} alt="" />}
			headingLevel="1"
			hasPadding
		>
			{/* <Notices additionalNotices={retentionNotices} /> */}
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
						<SaveButton onClick={saveSettings} isSaving={isSaving} />
					</>
				)}
			</Stack>
		</AdminPage>
	);
}
