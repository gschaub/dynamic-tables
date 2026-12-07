const path = require('path');
const defaultConfig = require('@wordpress/scripts/config/webpack.config');

const adminEntries = {
	'admin/main/index': path.resolve(__dirname, 'src/admin/index.js'),
};

module.exports = {
	...defaultConfig,
	entry: async () => ({
		...(await defaultConfig.entry()),
		...adminEntries,
	}),
};
