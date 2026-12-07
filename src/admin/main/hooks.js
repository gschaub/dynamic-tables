import { useState, useEffect } from '@wordpress/element';
import { useDispatch } from '@wordpress/data';
import apiFetch from '@wordpress/api-fetch';
import { store as noticeStore } from '@wordpress/notices';
import { __ } from '@wordpress/i18n';

const settingsPath = '/wp/v2/settings';

const getSettings = async () => {
	const { dtbk_settings: settings } = await apiFetch({ path: settingsPath });
	if (!settings || typeof settings !== 'object') {
		throw new Error('Invalid Dynamic Tables settings response.');
	}

	return settings;
};

const useSettings = () => {
	const [pageSettings, setPageSettings] = useState(null);
	const [isLoading, setIsLoading] = useState(true);
	const { createSuccessNotice, createErrorNotice } = useDispatch(noticeStore);

	useEffect(() => {
		getSettings()
			.then(settings => {
				setPageSettings({
					keep_tables_on_uninstall: settings.keep_tables_on_uninstall ?? true,
					cron_enabled: settings.cron_enabled ?? true,
					enable_block_defaults: settings.enable_block_defaults ?? true,
				});
			})
			.catch(() => {
				createErrorNotice(
					__('Could not load settings. Reload the page to retry.', 'dynamic-table-blocks')
				);
			})
			.finally(() => setIsLoading(false));
	}, [createErrorNotice]);

	const saveSettings = async () => {
		if (pageSettings === null) {
			return;
		}
		try {
			const settings = await getSettings();

			apiFetch({
				path: settingsPath,
				method: 'POST',
				data: {
					dtbk_settings: { ...settings, ...pageSettings },
				},
			});

			createSuccessNotice(__('Settings saved', 'dynamic-table-blocks'));
		} catch {
			createErrorNotice(__('Could not save settings. Try again.', 'dynamic-table-blocks'));
		}
	};

	return [pageSettings, setPageSettings, saveSettings, isLoading];
};

export default useSettings;
