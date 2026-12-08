<?php
/**
 * Registers Dynamic Tables options for the WordPress REST settings endpoint.
 *
 * @since 2.0.1
 */
namespace DynamicTableBlocks;

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly
}

class DTBK_Register_Settings {

	/**
	 * Register callbacks for REST settings initialization.
	 *
	 * @since 2.0.1
	 */
	public function __construct() {
		add_action( 'rest_api_init', array( $this, 'dtbk_settings' ), 5 );
		add_action( 'rest_api_init', array( $this, 'dtbk_system' ), 5 );
		add_action( 'rest_api_init', array( $this, 'dtbk_license' ), 5 );
	}

	/**
	 * Register the options used by the Main admin settings page.
	 *
	 * @since 2.0.1
	 *
	 * @return void
	 */
	public function dtbk_settings() {
		$default = dtbk_get_settings_defaults();
		$schema  = array(
			'type'       => 'object',
			'properties' => array(
				'keep_tables_on_uninstall' => array(
					'type' => 'boolean',
				),
				'cron_enabled'             => array(
					'type' => 'boolean',
				),
				'enable_block_defaults'    => array(
					'type' => 'boolean',
				),
			),
		);

		register_setting(
			'options',
			'dtbk_settings',
			array(
				'type'         => 'object',
				'default'      => $default,
				'show_in_rest' => array(
					'schema' => $schema,
				),
			)
		);
	}

	/**
	 * Register the system settings schema.
	 *
	 * @since 2.0.1
	 *
	 * @return void
	 */
	public function dtbk_system() {
		register_setting(
			'options',
			'dtbk_system',
			array(
				'type'         => 'object',
				'default'      => dtbk_get_system_defaults(),
				'show_in_rest' => false,
			)
		);
	}

	/**
	 * Placeholder for future license settings registration.
	 *
	 * @since 2.0.1
	 *
	 * @return void
	 */
	public function dtbk_license() {
		return;
	}
}
