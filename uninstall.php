<?php
/**
 * Apply Dynamic Tables data retention when WordPress deletes the plugin.
 *
 * @package dynamic-table-blocks
 * @since 2.0.1
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

require_once __DIR__ . '/includes/utility-functions.php';
require_once __DIR__ . '/includes/admin/upgrades.php';

if ( ! is_multisite() ) {
	\DynamicTableBlocks\DynamicTableBlocksVersionManagement::uninstall_dynamic_table_blocks();
	return;
}

$dtbk_site_ids = get_sites(
	array(
		'fields' => 'ids',
		'number' => 0,
	)
);

foreach ( $dtbk_site_ids as $dtbk_site_id ) {
	switch_to_blog( $dtbk_site_id );
	\DynamicTableBlocks\DynamicTableBlocksVersionManagement::uninstall_dynamic_table_blocks();
	restore_current_blog();
}
