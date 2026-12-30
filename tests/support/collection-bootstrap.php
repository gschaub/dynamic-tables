<?php
/**
 * Minimal WordPress shims for exercising collection queries on disposable SQLite.
 */

declare(strict_types=1);

// WordPress shims share this CLI-only bootstrap. The database adapter uses in-memory SQLite.
// phpcs:disable Generic.Files.OneObjectStructurePerFile, Universal.Files.SeparateFunctionsFromOO, WordPress.DB.RestrictedClasses

define( 'ABSPATH', __DIR__ );
define( 'ARRAY_A', 'ARRAY_A' );

class WP_Error {
	public function __construct(
		public string $code,
		public string $message,
		public array $data
	) {}

	public function get_error_code() {
		return $this->code;
	}
}

class WP_REST_Response {
	public function __construct( public array $data ) {}
}

class WP_REST_Controller {
	protected $namespace;
	protected $rest_base;

	public function get_collection_params() {
		return array(
			'context'  => array(),
			'per_page' => array(),
		);
	}

	protected function prepare_response_for_collection( $response ) {
		return $response->data;
	}
}

final class Collection_Request extends ArrayObject {
	public function is_method( $method ) {
		return 'GET' === $method;
	}
}

function __( $message ) {
	return $message;
}

function current_user_can( $capability ) {
	return 'author' === $GLOBALS['collection_test_role'] &&
		in_array( $capability, array( 'edit_posts', 'publish_posts' ), true );
}

function rest_authorization_required_code() {
	return 'anonymous' === $GLOBALS['collection_test_role'] ? 401 : 403;
}

function is_wp_error( $response ) {
	return $response instanceof WP_Error;
}

function rest_ensure_response( $data ) {
	return new WP_REST_Response( $data );
}

function maybe_unserialize( $data ) {
	return 'a:0:{}' === $data ? array() : $data;
}

/**
 * Execute the plugin's generated SELECT in SQLite with wpdb's error contract.
 */
final class Collection_Test_Database {
	public string $prefix = 'test_';
	public string $last_error = '';
	public int $reads = 0;

	public function __construct( private PDO $database, private bool $throw_errors = false ) {}

	public function prepare( $query, $args ) {
		$args = array_values( $args );
		$sql  = preg_replace_callback(
			'/%[isd]/',
			function ( $placeholder ) use ( &$args ) {
				if ( empty( $args ) ) {
					throw new LogicException( 'Fixture query has an unbound placeholder.' );
				}

				$value = array_shift( $args );
				return match ( $placeholder[0] ) {
					'%i' => '"' . str_replace( '"', '""', (string) $value ) . '"',
					'%s' => $this->database->quote( (string) $value ),
					'%d' => (string) (int) $value,
				};
			},
			$query
		);
		if ( ! empty( $args ) ) {
			throw new LogicException( 'Fixture query has unused arguments.' );
		}
		return $sql;
	}

	public function get_results( $query, $format ) {
		if ( ARRAY_A !== $format ) {
			throw new LogicException( 'Collection fixtures expect associative query rows.' );
		}
		++$this->reads;
		$this->last_error = '';
		try {
			return $this->database->query( $query )->fetchAll( PDO::FETCH_ASSOC );
		} catch ( PDOException $error ) {
			$this->last_error = $error->getMessage();
			if ( $this->throw_errors ) {
				throw $error;
			}
			// wpdb can return an empty result array and report the SQL error separately.
			return array();
		}
	}
}

require dirname( __DIR__, 2 ) . '/includes/dynamic-table-blocks-db-persist.php';
require dirname( __DIR__, 2 ) . '/includes/api/dynamic-table-blocks-api.php';
require dirname( __DIR__, 2 ) . '/includes/dynamic-table-blocks-rest-api.php';

final class Collection_Test_Controller extends \DynamicTableBlocks\Dynamic_Tables_REST_Controller {
	public function verify_internal_signature( $request ) {
		return false;
	}

	public function prepare_item_for_response( $item, $request ) {
		// WordPress's response formatting is tested over HTTP on the deployed site.
		return new WP_REST_Response( $item );
	}
}
