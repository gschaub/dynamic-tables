<?php
/**
 * Collection regression tests using the real controller, API and query builder.
 */

declare(strict_types=1);

// This CLI suite writes diagnostics to the terminal and creates its own wpdb fixture.
// phpcs:disable WordPress.Security.EscapeOutput, WordPress.WP.AlternativeFunctions.file_system_operations_fwrite

if ( 'cli' !== PHP_SAPI ) {
	exit( 1 );
}

if ( ! extension_loaded( 'pdo_sqlite' ) ) {
	fwrite( STDERR, "Enable the PHP pdo_sqlite extension to run these tests.\n" );
	exit( 1 );
}

require __DIR__ . '/support/collection-bootstrap.php';

function check_same( $expected, $actual, $message ) {
	if ( $expected !== $actual ) {
		throw new RuntimeException( $message );
	}
}

function list_saved_tables( $parameters = array(), $role = 'author' ) {
	$GLOBALS['collection_test_role'] = $role;
	$controller = new Collection_Test_Controller();
	$request    = new Collection_Request(
		$parameters + array(
			'per_page' => 10,
			'status'   => array( 'saved' ),
			'orderby'  => 'id',
			'order'    => 'desc',
		)
	);
	$permission = $controller->get_items_permissions_check( $request );
	return true === $permission ? $controller->get_items( $request ) : $permission;
}

function check_retrieval_error( $response, $database, $message ) {
	check_same( true, str_contains( $database->last_error, 'no such table' ), 'SQLite must report a real missing-table error.' );
	check_same( true, $response instanceof WP_Error, $message );
	check_same( 'rest_tables_retrieval', $response->code, 'Wrong database failure code.' );
	check_same( 500, $response->data['status'], 'Wrong database failure status.' );
}

function create_fixture_database( $with_saved_table = false, $throw_errors = false ) {
	global $wpdb;

	$database = new PDO( 'sqlite::memory:' ); // phpcs:ignore WordPress.DB.RestrictedClasses -- isolated SQLite fixture.
	// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- local SQL fixture.
	$database->exec( file_get_contents( __DIR__ . '/fixtures/collection.sql' ) );
	if ( $with_saved_table ) {
		$database->exec( "INSERT INTO test_dtbk_tables VALUES (1, 0, 'Regression table', 'saved', 'a:0:{}')" );
	}
	$wpdb = new Collection_Test_Database( $database, $throw_errors ); // phpcs:ignore WordPress.WP.GlobalVariablesOverride -- test adapter.
	return $database;
}

$cases = array(
	'empty saved collection'                          => function () {
		create_fixture_database();
		$response = list_saved_tables();
		check_same( true, $response instanceof WP_REST_Response, 'An empty collection must succeed.' );
		check_same( array(), $response->data, 'Expected an empty list.' );
	},
	'populated saved collection'                      => function () {
		create_fixture_database( true );
		$response = list_saved_tables();
		check_same( true, $response instanceof WP_REST_Response, 'A populated collection must succeed.' );
		check_same( 1, count( $response->data ), 'Expected exactly one saved table.' );
		check_same( 1, $response->data[0]['id'], 'Wrong table returned.' );
		check_same( 'Regression table', $response->data[0]['header']['table_name'], 'Wrong table name.' );
	},
	'filter excludes existing saved table'            => function () {
		create_fixture_database( true );
		$response = list_saved_tables( array( 'status' => array( 'new' ) ) );
		check_same( true, $response instanceof WP_REST_Response, 'A no-match filter must succeed.' );
		check_same( array(), $response->data, 'Expected no matching tables.' );
	},
	'unauthorized requests do not query the database' => function () {
		global $wpdb;
		create_fixture_database( true );
		$reads = $wpdb->reads;
		foreach ( array(
			'anonymous'  => 401,
			'subscriber' => 403,
		) as $role => $status ) {
			$response = list_saved_tables( array(), $role );
			check_same( 'rest_forbidden_context', $response->code, 'Unexpected authorization error code.' );
			check_same( $status, $response->data['status'], 'Unexpected authorization status.' );
		}
		check_same( $reads, $wpdb->reads, 'Authorization must precede database reads.' );
	},
	'real related-row query error stays a 500'        => function () {
		global $wpdb;
		$database = create_fixture_database( true );
		$database->exec( 'DROP TABLE test_dtbk_table_rows' );
		check_retrieval_error( list_saved_tables(), $wpdb, 'A failed related-row query must not return a partial collection.' );
	},
	'real collection query error stays a 500'         => function () {
		global $wpdb;
		$database = create_fixture_database();
		$database->exec( 'DROP TABLE test_dtbk_tables' );
		check_retrieval_error( list_saved_tables(), $wpdb, 'A failed collection query must not return an empty collection.' );
	},
	'thrown database error stays a 500'               => function () {
		global $wpdb;
		$database = create_fixture_database( false, true );
		$database->exec( 'DROP TABLE test_dtbk_tables' );
		check_retrieval_error( list_saved_tables(), $wpdb, 'A thrown database error must not return an empty collection.' );
	},
);

$selected = $argv[1] ?? null;
if ( count( $argv ) > 2 || ( null !== $selected && ! isset( $cases[ $selected ] ) ) ) {
	fwrite( STDERR, "Choose a known collection case or omit it to run all cases.\n" );
	exit( 2 );
}
if ( null !== $selected ) {
	$cases = array( $selected => $cases[ $selected ] );
}

$failures = 0;
foreach ( $cases as $name => $run ) {
	try {
		$run();
		echo "PASS $name\n";
	} catch ( Throwable $error ) {
		++$failures;
		fwrite( STDERR, "FAIL $name: {$error->getMessage()}\n" );
	}
}

exit( $failures > 0 ? 1 : 0 );
