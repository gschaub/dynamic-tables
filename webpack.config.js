const path = require('path');
const defaultConfig = require('@wordpress/scripts/config/webpack.config');

const adminEntries = {
	'admin/main/index': path.resolve(__dirname, 'src/admin/index.js'),
};

const extendConfig = config => {
	if (config.name !== 'scripts') {
		return config;
	}

	return {
		...config,
		entry: async () => ({
			...(await config.entry()),
			...adminEntries,
		}),
	};
};

module.exports = Array.isArray(defaultConfig)
	? defaultConfig.map(extendConfig)
	: extendConfig(defaultConfig);
