<?php
/**
 * Registers WordPress Settings.
 */
namespace DynamicTableBlocks;

if ( ! defined( 'ABSPATH' ) ) {
	exit; // Exit if accessed directly
}

class DTBK_Register_Settings {

	/**
	 * Constructor.
	 *
	 * @since 1.1.0
	 */
	public function __construct() {
		add_action( 'rest_api_init', array( $this, 'dtbk_settings' ), 5 );
		add_action( 'rest_api_init', array( $this, 'dtbk_system' ), 5 );
		add_action( 'rest_api_init', array( $this, 'dtbk_license' ), 5 );
	}

	public function dtbk_settings() {
		$default = array(
			'keep_tables_on_uninstall' => true,
			'cron_enabled'             => true,
			'enable_block_defaults'    => true,
		);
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

	public function dtbk_system() {
		$default = array(
			'version'           => '',
			'activation_status' => '',
			'token'             => '',
		);
		$schema  = array(
			'type'       => 'object',
			'properties' => array(
				'version'           => array(
					'type' => 'string',
				),
				'activation_status' => array(
					'type' => 'string',
					'enum' => array(
						'Active',
						'Uninstalled',
					),
				),
				'token'             => array(
					'type' => 'string',
				),
			),
		);

		register_setting(
			'options',
			'dtbk_system',
			array(
				'type'         => 'object',
				'default'      => $default,
				'show_in_rest' => array(
					'schema' => $schema,
				),
			)
		);
	}

	public function dtbk_license() {
		return;
	}
}
