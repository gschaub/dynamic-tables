import { useState, useEffect } from '@wordpress/element';
import { useDispatch } from '@wordpress/data';
import apiFetch from '@wordpress/api-fetch';
import { store as noticeStore } from '@wordpress/notices';
import { __ } from '@wordpress/i18n';

const settingsPath = '/wp/v2/settings';
const saveNoticeId = 'dtbk-settings-save';

const getSettingsError = (error, fallback) => {
	if (error?.code === 'rest_cookie_invalid_nonce' || error?.data?.status === 401) {
		return __('Refresh the page and sign in again if prompted.', 'dynamic-table-blocks');
	}

	if (error?.code === 'rest_forbidden') {
		return __(
			'Sorry, you do not have permission to manage these settings.',
			'dynamic-table-blocks'
		);
	}

	return fallback;
};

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
	const [isSaving, setIsSaving] = useState(false);
	const { createSuccessNotice, createErrorNotice, removeNotice } = useDispatch(noticeStore);

	useEffect(() => {
		getSettings()
			.then(settings => {
				setPageSettings({
					keep_tables_on_uninstall: settings.keep_tables_on_uninstall ?? true,
					cron_enabled: settings.cron_enabled ?? true,
					enable_block_defaults: settings.enable_block_defaults ?? true,
				});
			})
			.catch(error => {
				createErrorNotice(
					getSettingsError(
						error,
						__('Could not load settings. Reload the page to retry.', 'dynamic-table-blocks')
					)
				);
			})
			.finally(() => setIsLoading(false));
	}, [createErrorNotice]);

	const saveSettings = async () => {
		if (pageSettings === null || isSaving) {
			return;
		}

		setIsSaving(true);
		removeNotice(saveNoticeId);

		try {
			const settings = await getSettings();

			const { dtbk_settings: savedSettings } = await apiFetch({
				// apiFetch({
				path: settingsPath,
				method: 'POST',
				data: {
					dtbk_settings: { ...settings, ...pageSettings },
				},
			});

			if (Object.entries(pageSettings).some(([key, value]) => savedSettings?.[key] !== value)) {
				throw new Error('The saved Dynamic Tables settings did not match the submitted values.');
			}

			createSuccessNotice(__('Settings saved', 'dynamic-table-blocks'), { id: saveNoticeId });
		} catch (error) {
			createErrorNotice(
				getSettingsError(error, __('Could not save settings. Try again.', 'dynamic-table-blocks')),
				{ id: saveNoticeId }
			);
		} finally {
			setIsSaving(false);
		}
	};

	return [pageSettings, setPageSettings, saveSettings, isLoading, isSaving];
};

export default useSettings;
