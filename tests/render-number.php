<?php
/**
 * CLI regression for the front-end number formatter. Run with PHP Intl enabled.
 */

declare(strict_types=1);

if ( 'cli' !== PHP_SAPI ) {
	exit( 1 );
}

if ( ! extension_loaded( 'intl' ) ) {
	throw new RuntimeException( 'Enable the PHP intl extension to run this test.' );
}

define( 'ABSPATH', __DIR__ );

/**
 * Stub WordPress hook registration while loading the renderer.
 */
function add_action() {}

new class() {
	/**
	 * Load the helper in object scope, as the plugin bootstrap does.
	 */
	public function __construct() {
		require __DIR__ . '/../includes/render/render-helper.php';
	}
};

$cases = array(
	array( 'percent', '0.125', 1, '12.5%' ),
	array( 'percent', '0.12', 1, '12.0%' ),
	array( 'percent', '-0.125', 1, '(12.5%)' ),
	array( 'percent', '0.129', 0, '13%' ),
	array( 'percent', '0', 2, '0.00%' ),
	array( 'percent', '', 1, '' ),
	array( 'number', '1234.5', 1, '1,234.5' ),
	array( 'currency', '1234.5', 1, '$1,234.5' ),
);

foreach ( $cases as list( $format, $raw, $places, $expected ) ) {
	$actual = DynamicTableBlocks\format_display_number(
		array(
			'attributes' => array( 'value' => array( 'indexText' => $raw ) ),
			'data_type'  => array(
				'settings' => array(
					'format'        => $format,
					'formatOptions' => array(
						'decimalPlaces'      => $places,
						'thousandSeparator'  => true,
						'showCurrencySymbol' => 'currency' === $format,
						'bracketNegative'    => true,
					),
				),
			),
		)
	);
	if ( $expected !== $actual ) {
		// phpcs:ignore WordPress.Security.EscapeOutput.ExceptionNotEscaped -- CLI-only diagnostic.
		throw new RuntimeException( "Expected '$expected' for '$raw' in $format format with $places decimal places, got '$actual'." );
	}
}

echo "PASS number format matrix\n";
