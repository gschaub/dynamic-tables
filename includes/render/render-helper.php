<?php
/**
 * Functions that support front end table rendering.
 *
 * This file includes many utility functions that are required to render a
 * table block on the front end.  It keeps the primary render.php file primarily
 * reserved for html output.
 *
 * @since 1.0.0
 */
namespace DynamicTableBlocks;

// Exit if accessed directly.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

use NumberFormatter;
add_action( 'enqueue_scripts', array( $this, 'enqueue_images' ) );

/**
 * Returns plugin image URLs for use in PHP rendering.
 *
 * @since 1.4.3
 *
 * @return array
 */
function get_image_urls() {
	return array(
		'checkboxFreeformChecked'   => dtbk_get_setting( 'url' ) . 'assets/icons/checkbox/freeform-checked.svg',
		'checkboxFreeformUnchecked' => dtbk_get_setting( 'url' ) . 'assets/icons/checkbox/freeform-unchecked.svg',
		'checkboxIconChecked'       => dtbk_get_setting( 'url' ) . 'assets/icons/checkbox/status-icon-checked.svg',
		'checkboxIconUnchecked'     => dtbk_get_setting( 'url' ) . 'assets/icons/checkbox/status-icon-unchecked.svg',
	);
}

/**
 * Converts a column id (number) to the column id letter
 *
 * Converts a positive column number to its spreadsheet-style letter
 * representation. Zero is reserved for table borders.
 *
 * @since 1.0.0
 * @since 2.0.0 - Correct spreadsheet-style conversion for column 26 and beyond
 *
 * @param int $letter_number Integer to be converted to a string of one or more letters
 * @return string Letter representation of the provided number.
 */
function number_to_letter( $letter_number ) {
	$column_number = (int) $letter_number;

	if ( 0 === $column_number ) {
		return '0';
	}

	$letter_digit = '';

	while ( $column_number > 0 ) {
		--$column_number;
		$letter_digit = chr( ord( 'A' ) + ( $column_number % 26 ) ) . $letter_digit;
		$column_number = intdiv( $column_number, 26 );
	}

	return $letter_digit;
}


/**
 * Does render request originate from an editor preview context?
 *
 * Description - Detects whether this render is being executed for an editor preview
 * context (post editor, site editor, inserter preview, etc.).
 *
 * @since 1.1.0
 *
 * @return bool True if editor preview request, false otherwise.
 */
function dtbk_is_editor_preview_request() {
	// Classic wp-admin block editor.
	if ( is_admin() ) {
		// Post editor, widgets editor, etc.
		if ( function_exists( 'get_current_screen' ) ) {
			$screen = get_current_screen();
			if ( $screen && ! empty( $screen->is_block_editor ) ) {
				return true;
			}
		}
	}

	// REST-based previews (used by post editor, site editor, inserter, etc.).
	if ( defined( 'REST_REQUEST' ) && REST_REQUEST ) {
		$context = $_REQUEST['context'] ?? null; // phpcs:ignore WordPress.Security.NonceVerification

		if ( $context === 'edit' ) {
			return true;
		}

		$uri = $_SERVER['REQUEST_URI'] ?? '';
		if ( $context === 'edit' && strpos( $uri, '/wp-json/wp/v2/posts' ) !== false ) {
			return true;
		}
	}

	// Fallback: some previews come in via AJAX.
	if ( wp_doing_ajax() ) {
		$action = $_POST['action'] ?? ''; // phpcs:ignore WordPress.Security.NonceVerification
		if ( is_string( $action ) && strpos( $action, 'edit-' ) !== false ) {
			return true;
		}
	}
	return false;
}


/**
 * Build a stable DOM id base for a rendered table instance.
 *
 * Stored logical cell ids remain spreadsheet coordinates such as C2. This helper
 * scopes DOM ids by table id so multiple tables can coexist on the same page.
 *
 * @since 1.2.6
 *
 * @param  int|string $table_id Persisted table id
 * @return string               DOM id base
 */
function get_table_tag_id_base( $table_id ) {
	$base_tag_id = absint( $table_id );
	return 'dtbk-table-' . strval( $base_tag_id );
}

/**
 * Return the DOM id for the rendered table title.
 *
 * @since 1.2.6
 *
 * @param  int|string $table_id Persisted table id
 * @return string               Title DOM id
 */
function get_table_title_tag_id( $table_id ) {
	return get_table_tag_id_base( $table_id ) . '-title';
}

/**
 * Return the DOM id for the rendered grid wrapper.
 *
 * @since 1.2.6
 *
 * @param  int|string $table_id Persisted table id
 * @return string               Grid DOM id
 */
function get_table_grid_tag_id( $table_id ) {
	return get_table_tag_id_base( $table_id ) . '-grid';
}

/**
 * Return a unique DOM id for a rendered cell.
 *
 * Stored logical cell ids remain unchanged and may still be used as C2, D14, etc.
 * This helper only scopes the DOM id used in rendered markup.
 *
 * @since 1.2.6
 *
 * @param  int|string $table_id Persisted table id
 * @param  string     $cell_id  Logical cell id
 * @return string               Cell DOM id
 */
function get_table_cell_tag_id( $table_id, $cell_id ) {
	$normalized_cell_id = preg_replace( '/[^A-Za-z0-9_-]+/', '-', trim( (string) $cell_id ) );
	$normalized_cell_id = trim( $normalized_cell_id, '-' );

	if ( '' === $normalized_cell_id ) {
		$normalized_cell_id = 'cell';
	}

	return get_table_tag_id_base( $table_id ) . '-cell-' . $normalized_cell_id;
}

/**
 * Retrieve attribute values for the table header.
 *
 * Ensure all current table attributes are available for rendering even if the
 * table doesn't contain all values.  We fill in the gaps with attribute defaults
 * as needed.
 *
 * @since 1.0.0
 * @since 1.4.2 - Consolidate on single source for default attributes
 *
 * @param  array $table_header Metadata about the table
 * @return array Table attributes
 */
function get_table_header_attributes( $table_header ) {

	$table_default_attributes = get_default_table_attributes();

	$stored_table_attributes  = is_array( $table_header['attributes'] ?? null )
		? $table_header['attributes']
		: array();
	$table_header_attributes  = array_merge( $table_default_attributes, $stored_table_attributes );

	$table_header_attributes['frontEndOptions'] = array_merge(
		$table_default_attributes['frontEndOptions'],
		is_array( $stored_table_attributes['frontEndOptions'] ?? null )
			? $stored_table_attributes['frontEndOptions']
			: array()
	);

	return $table_header_attributes;
}

/**
 * Add front-end view metadata to table columns.
 *
 * The stable column reference identifies a column while its position changes.
 * The persisted column ID remains the source coordinate used to find cells.
 *
 * @param array  $columns      Table columns.
 * @param string $table_tag_id Unique table element ID.
 *
 * @return array Columns prepared for the Interactivity API.
 */
function prepare_interactive_columns( $columns, $table_tag_id ) {
	$interactive_columns = array();

	foreach ( $columns as $column ) {
		$column_id    = $column['column_id'] ?? '';
		$column_ref   = (string) ( $column['column_ref'] ?? $column_id );
		$column_label = $column['column_name'] ?? '';

		if ( '' === trim( (string) $column_label ) ) {
			$column_label = sprintf(
				/* translators: %s: Column identifier. */
				__( 'Column %s', 'dynamic-table-blocks' ),
				$column_id
			);
		}

		$column_menu_id = sprintf(
			'%s-column-%s-options',
			$table_tag_id,
			sanitize_html_class( $column_ref )
		);

		$column['column_ref'] = $column_ref;
		$column['view']       = array(
			'label'         => $column_label,
			'menu_id'       => $column_menu_id,
			'grid_track'    => trim( process_columns( array( $column ) ) ),
			'options_label' => sprintf(
				/* translators: %s: Column name. */
				__( 'Options for %s', 'dynamic-table-blocks' ),
				$column_label
			),
			'close_label'   => sprintf(
				/* translators: %s: Column name. */
				__( 'Close options for %s', 'dynamic-table-blocks' ),
				$column_label
			),
		);

		$interactive_columns[] = $column;
	}

	return $interactive_columns;
}

/**
 * Return columns in the current per-instance view order.
 *
 * Columns missing from the stored order are appended so newly introduced
 * columns remain visible.
 *
 * @return array Ordered columns.
 */
function get_interactive_ordered_columns() {
	$state       = wp_interactivity_state( 'dtbk-tables' );
	$context     = wp_interactivity_get_context( 'dtbk-tables' );
	$table_id    = $context['tableId'] ?? 0;
	$column_view = $context['columnView'] ?? array();
	$order       = is_array( $column_view['order'] ?? null )
		? $column_view['order']
		: array();
	$columns     = $state['tables'][ $table_id ]['columns'] ?? array();
	$columns_by_ref = array();
	$ordered_columns = array();
	$used_refs        = array();

	foreach ( $columns as $column ) {
		$column_ref                    = (string) ( $column['column_ref'] ?? $column['column_id'] ?? '' );
		$columns_by_ref[ $column_ref ] = $column;
	}

	foreach ( $order as $column_ref ) {
		$column_ref = (string) $column_ref;

		if ( isset( $columns_by_ref[ $column_ref ] ) && ! isset( $used_refs[ $column_ref ] ) ) {
			$ordered_columns[]       = $columns_by_ref[ $column_ref ];
			$used_refs[ $column_ref ] = true;
		}
	}

	foreach ( $columns as $column ) {
		$column_ref = (string) ( $column['column_ref'] ?? $column['column_id'] ?? '' );

		if ( ! isset( $used_refs[ $column_ref ] ) ) {
			$ordered_columns[]       = $column;
			$used_refs[ $column_ref ] = true;
		}
	}

	return $ordered_columns;
}

/**
 * Return the stable references of columns hidden in the current view.
 *
 * @return array Hidden column references.
 */
function get_interactive_hidden_column_refs() {
	$context            = wp_interactivity_get_context( 'dtbk-tables' );
	$hidden_column_refs = $context['columnView']['hiddenColumnRefs'] ?? array();

	if ( ! is_array( $hidden_column_refs ) ) {
		return array();
	}

	return array_values(
		array_unique(
			array_map( 'strval', $hidden_column_refs )
		)
	);
}

/**
 * Return ordered columns that are visible in the current view.
 *
 * @return array Visible columns.
 */
function get_interactive_visible_columns() {
	$hidden_column_refs = array_fill_keys(
		get_interactive_hidden_column_refs(),
		true
	);

	return array_values(
		array_filter(
			get_interactive_ordered_columns(),
			static function ( $column ) use ( $hidden_column_refs ) {
				$column_ref = (string) ( $column['column_ref'] ?? $column['column_id'] ?? '' );

				return ! isset( $hidden_column_refs[ $column_ref ] );
			}
		)
	);
}

/**
 * Return the stable reference for the column in the current context.
 *
 * Column menus provide a column context, while rendered header cells provide
 * a cell context containing the column ID.
 *
 * @return string Current column reference, or an empty string.
 */
function get_interactive_current_column_ref() {
	$context = wp_interactivity_get_context( 'dtbk-tables' );

	if ( isset( $context['column']['column_ref'] ) ) {
		return (string) $context['column']['column_ref'];
	}

	$column_id = $context['cell']['column_id'] ?? null;

	if ( null === $column_id ) {
		return '';
	}

	$state    = wp_interactivity_state( 'dtbk-tables' );
	$table_id = $context['tableId'] ?? 0;
	$columns  = $state['tables'][ $table_id ]['columns'] ?? array();

	foreach ( $columns as $column ) {
		if ( (string) ( $column['column_id'] ?? '' ) === (string) $column_id ) {
			return (string) ( $column['column_ref'] ?? $column['column_id'] ?? '' );
		}
	}

	return '';
}

/**
 * Determine whether the current column is hidden.
 *
 * @return bool Whether the current column is hidden.
 */
function is_interactive_current_column_hidden() {
	$current_column_ref = get_interactive_current_column_ref();

	return in_array(
		$current_column_ref,
		get_interactive_hidden_column_refs(),
		true
	);
}

/**
 * Return the current column's active sort direction.
 *
 * Hidden columns cannot be sorted.
 *
 * @return string|null Ascending, descending, or null when unsorted.
 */
function get_interactive_current_column_sort_direction() {
	if ( is_interactive_current_column_hidden() ) {
		return null;
	}

	$context            = wp_interactivity_get_context( 'dtbk-tables' );
	$current_column_ref = get_interactive_current_column_ref();
	$sort               = $context['columnView']['sort'] ?? array();
	$sort_column_ref    = (string) ( $sort['columnRef'] ?? '' );
	$sort_direction     = $sort['direction'] ?? null;

	if ( $current_column_ref !== $sort_column_ref ) {
		return null;
	}

	if ( ! in_array( $sort_direction, array( 'ascending', 'descending' ), true ) ) {
		return null;
	}

	return $sort_direction;
}

/**
 * Return the current column's position in the interactive column order.
 *
 * @return int Zero-based column position, or -1 when no column is in scope.
 */
function get_interactive_current_column_position() {
	$context            = wp_interactivity_get_context();
	$current_column_ref = (string) ( $context['column']['column_ref'] ?? '' );

	foreach ( get_interactive_ordered_columns() as $position => $column ) {
		$column_ref = (string) ( $column['column_ref'] ?? $column['column_id'] ?? '' );

		if ( $column_ref === $current_column_ref ) {
			return $position;
		}
	}

	return -1;
}

/**
 * Render the selectable column menu options.
 *
 * @return void
 */
function render_interactive_column_menu() {
	$reorder_actions = array(
		'move-to-top'    => array(
			'label'   => __( 'Move to top', 'dynamic-table-blocks' ),
			'icon'    => '▲',
			'handler' => 'actions.moveColumnToTop',
			'enabled' => 'state.canMoveColumnUp',
		),
		'move-up'        => array(
			'label'   => __( 'Move up', 'dynamic-table-blocks' ),
			'icon'    => '▲',
			'handler' => 'actions.moveColumnUp',
			'enabled' => 'state.canMoveColumnUp',
		),
		'move-down'      => array(
			'label'   => __( 'Move down', 'dynamic-table-blocks' ),
			'icon'    => '▼',
			'handler' => 'actions.moveColumnDown',
			'enabled' => 'state.canMoveColumnDown',
		),
		'move-to-bottom' => array(
			'label'   => __( 'Move to bottom', 'dynamic-table-blocks' ),
			'icon'    => '▼',
			'handler' => 'actions.moveColumnToBottom',
			'enabled' => 'state.canMoveColumnDown',
		),
	);

	?>
	<template
		data-wp-each--column="state.orderedColumns"
		data-wp-each-key="context.column.column_ref"
	>
		<li class="grid-control__column-menu-item">
			<button
				type="button"
				class="grid-control__column-menu-button"
				data-wp-bind--data-dtbk-column-ref="context.column.column_ref"
				data-wp-bind--popovertarget="context.column.view.menu_id"
			>
				<span
					class="grid-control__column-menu-label"
					data-wp-text="context.column.view.label"
				></span>
				<span class="grid-control__column-menu-controls">
					<span
						class="grid-control__column-menu-status"
						aria-hidden="true"
						data-wp-bind--hidden="!state.isCurrentColumnHidden"
					>
						<svg
							class="grid-control__column-menu-status-icon"
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="1.5"
							focusable="false"
						>
							<path d="M8 21L10.6587 15.1842M13.1523 9.72929L13.8553 8.19144L16 3.5M20.0645 13C19.2118 11.2841 17.8276 9.87898 16.1272 9M3.93555 13C5.40825 10.0366 8.46631 8 12 8C12.636 8 13.2566 8.06597 13.8553 8.19144M13.1523 9.72929C12.7975 9.58156 12.4083 9.5 12 9.5C10.3431 9.5 9 10.8431 9 12.5C9 13.6747 9.67519 14.6917 10.6587 15.1842M13.1523 9.72929L10.6587 15.1842M13.1755 15.261C14.2481 14.8037 15 13.7397 15 12.5C15 12.1819 14.9505 11.8753 14.8587 11.5876" />
							<path
								d="M12 9.5C10.3431 9.5 9 10.8431 9 12.5C9 13.6747 9.67519 14.6917 10.6587 15.1842L13.1523 9.72929C12.7975 9.58156 12.4083 9.5 12 9.5Z"
								fill="currentColor"
							/>
						</svg>
					</span>
					<span
						class="grid-control__column-menu-status grid-control__column-menu-status--sort"
						aria-hidden="true"
						data-wp-bind--hidden="!state.isCurrentColumnSortedAscending"
					>
						<span class="grid-control__column-menu-sort-indicator">
							&#9650;
						</span>
					</span>
					<span
						class="grid-control__column-menu-status grid-control__column-menu-status--sort"
						aria-hidden="true"
						data-wp-bind--hidden="!state.isCurrentColumnSortedDescending"
					>
						<span class="grid-control__column-menu-sort-indicator">
							&#9660;
						</span>
					</span>
					<span class="grid-control__column-menu-more" aria-hidden="true">
						&#x22ef;
					</span>
				</span>
			</button>

			<div
				class="grid-control__popover grid-control__column-submenu"
				data-wp-bind--id="context.column.view.menu_id"
				data-wp-bind--aria-label="context.column.view.options_label"
				popover
			>
				<button
					type="button"
					class="grid-control__popover-close grid-control__column-submenu-close"
					data-wp-bind--aria-label="context.column.view.close_label"
					data-wp-bind--popovertarget="context.column.view.menu_id"
					popovertargetaction="hide"
				>
					<span aria-hidden="true">&times;</span>
				</button>
				<ul class="grid-control__column-submenu-list">
					<?php
					foreach ( $reorder_actions as $action => $action_data ) {
						?>
						<li>
							<button
								type="button"
								class="grid-control__column-submenu-action"
								data-dtbk-column-action="<?php echo esc_attr( $action ); ?>"
								data-wp-bind--data-dtbk-column-ref="context.column.column_ref"
								data-wp-on--click="<?php echo esc_attr( $action_data['handler'] ); ?>"
								data-wp-bind--disabled="<?php echo esc_attr( '!' . $action_data['enabled'] ); ?>"
							>
								<span
									class="grid-control__column-submenu-arrow grid-control__column-submenu-arrow--<?php echo esc_attr( $action ); ?>"
									aria-hidden="true"
								>
									<?php echo esc_html( $action_data['icon'] ); ?>
								</span>
								<span class="grid-control__column-submenu-action-label">
									<?php echo esc_html( $action_data['label'] ); ?>
								</span>
							</button>
						</li>
					<?php } ?>
					<li class="grid-control__column-submenu-separator">
						<label class="grid-control__column-submenu-checkbox">
							<input
								type="checkbox"
								class="grid-control__column-submenu-checkbox-input"
								data-dtbk-column-action="hide"
								data-wp-bind--data-dtbk-column-ref="context.column.column_ref"
								data-wp-bind--value="context.column.column_ref"
								data-wp-bind--checked="state.isCurrentColumnHidden"
								data-wp-on--change="actions.toggleColumnHidden"
							/>
							<span>
								<?php esc_html_e( 'Hide column', 'dynamic-table-blocks' ); ?>
							</span>
						</label>
					</li>
					<li>
						<div class="grid-control__column-submenu-sort">
							<span class="grid-control__column-submenu-sort-label">
								<?php esc_html_e( 'Sort order', 'dynamic-table-blocks' ); ?>
							</span>
							<span
								class="grid-control__column-submenu-sort-buttons"
								role="group"
								aria-label="<?php esc_attr_e( 'Sort order', 'dynamic-table-blocks' ); ?>"
							>
								<button
									type="button"
									class="grid-control__column-submenu-sort-button"
									aria-label="<?php esc_attr_e( 'Sort ascending', 'dynamic-table-blocks' ); ?>"
									title="<?php esc_attr_e( 'Sort ascending', 'dynamic-table-blocks' ); ?>"
									data-wp-bind--aria-pressed="state.isCurrentColumnSortedAscending"
									data-wp-bind--disabled="state.isCurrentColumnHidden"
									data-wp-on--click="actions.toggleSortAscending"
								>
									<span aria-hidden="true">&#9650;</span>
								</button>
								<button
									type="button"
									class="grid-control__column-submenu-sort-button"
									aria-label="<?php esc_attr_e( 'Sort descending', 'dynamic-table-blocks' ); ?>"
									title="<?php esc_attr_e( 'Sort descending', 'dynamic-table-blocks' ); ?>"
									data-wp-bind--aria-pressed="state.isCurrentColumnSortedDescending"
									data-wp-bind--disabled="state.isCurrentColumnHidden"
									data-wp-on--click="actions.toggleSortDescending"
								>
									<span aria-hidden="true">&#9660;</span>
								</button>
							</span>
						</div>
					</li>
				</ul>
			</div>
		</li>
	</template>
	<?php
}
/**
 * Converts row attributes into css variables
 *
 * Retrieve table rows, provide default attribute values for missing attribibutes,
 * and generate css variable values.  Returns an array of css styles associated with
 * each row in the filter.
 *
 * @since 1.0.0
 * @since 1.2.0 Update to support cell data type based on column data type attribute.
 *
 * @param  array  $rows All table rows
 * @param  string $filter identifies whether process table header vs. body rows.
 * @return array css variables for table row
 */
function process_rows( $rows, $filter ) {

	$row_default_attributes = array(
		'rowHeightType'     => 'Auto',
		'minHeight'         => 0,
		'minHeightUnits'    => 'em',
		'maxHeight'         => 0,
		'maxHeightUnits'    => 'em',
		'fixedHeight'       => 0,
		'fixedHeightUnits'  => 'em',
		'isHeader'          => false,
		'verticalAlignment' => 'none',
	);

	$return_result         = array();
	$return_rows           = array();
	$return_grid_row_style = '';

	foreach ( $rows as $row ) {
		$row_attributes = array_merge( $row_default_attributes, $row['attributes'] );

		switch ( $filter ) {
			case 'is_header':
				if ( $row_attributes['isHeader'] === true ) {
					$grid_row_style = format_row( $row_attributes );
					$grid_row       = array(
						'row_id'       => $row['row_id'],
						'gridRowStyle' => $grid_row_style,
					);
					array_push( $return_rows, $grid_row );
					$return_grid_row_style .= $grid_row_style;
				}
				break;
			case 'is_body':
				if ( $row_attributes['isHeader'] !== true ) {
					$grid_row_style = format_row( $row_attributes );
					$grid_row       = array(
						'row_id'       => $row['row_id'],
						'gridRowStyle' => $grid_row_style,
					);
					array_push( $return_rows, $grid_row );
					$return_grid_row_style .= $grid_row_style;
				}
				break;
		}
	}

	$return_result = array(
		'rows'           => $return_rows,
		'grid_row_style' => $return_grid_row_style,
	);

	return $return_result;
}

/**
 * Create the css variable for one row based on the passed attributes
 *
 * @since 1.0.0
 * @see process_rows()
 *
 * @param  array $row_attributes All attributes associated with a single table row
 * @return string formatted css variable
 */
function format_row( $row_attributes ) {

	list('rowHeightType'    => $row_height_type,
		'minHeight'         => $min_height,
		'minHeightUnits'    => $min_height_units,
		'maxHeight'         => $max_height,
		'maxHeightUnits'    => $max_height_units,
		'fixedHeight'       => $fixed_height,
		'fixedHeightUnits'  => $fixed_height_units,
		'verticalAlignment' => $vertical_alignment,
	) = $row_attributes;

	$sizing         = '';
	$grid_row_style = '';

	switch ( $row_height_type ) {
		case 'Auto':
			$grid_row_style .= 'auto ';
			break;
		case 'Fixed':
			$grid_row_style .= strval( $fixed_height ) . $fixed_height_units . ' ';
			break;
		case 'Custom':
			$sizing          = 'minmax(' . strval( $min_height ) . $min_height_units . ', ' . strval( $max_height ) . $max_height_units . ') ';
			$grid_row_style .= $sizing;
			break;
		default:
			error_log( 'Unrecognized Attibute Type' );
	}

	return $grid_row_style;
}

/**
 * Create grid-template-columns CSS variable.
 *
 * Loop each column and build the CSS variable from the attributes as formatted
 * and concatenated.
 *
 * @since 1.0.0
 * @param  array $columns Array of columns in the table
 * @return string CSS value for grid-tempalte-columns
 */
function process_columns( $columns ) {
	$new_grid_column_style = '';

	foreach ( $columns as $index => $column ) {

		list('columnWidthType' => $column_width_type,
			'minWidth' => $min_width,
			'minWidthUnits' => $min_width_units,
			'maxWidth' => $max_width,
			'maxWidthUnits' => $max_width_units,
			'fixedWidth' => $fixed_width,
			'fixedWidthUnits' => $fixed_width_units,
			'disableForTablet' => $disable_for_tablet,
			'disableForPhone' => $disable_for_phone,
			'isFixedLeftColumnGroup' => $is_fixed_left_column_group,
			'horizontalAlignment' => $horizontal_alignment
		) = $column['attributes'];

		$sizing = '';

		switch ( $column_width_type ) {
			case 'Proportional':
				if ( $min_width > 0 ) {
					$sizing = 'minmax(' . strval( $min_width ) . $min_width_units . ', ' . strval( $max_width ) . 'fr) ';
				} else {
					$sizing = $max_width . 'fr ';
				}
				$new_grid_column_style .= $sizing;
				break;
			case 'Auto':
				$new_grid_column_style .= 'auto ';
				break;
			case 'Fixed':
				$new_grid_column_style .= strval( $fixed_width ) . $fixed_width_units . ' ';
				break;
			case 'Custom':
				$sizing                 = 'minmax(' . strval( $min_width ) . $min_width_units . ', ' . strval( $max_width ) . $max_width_units . ') ';
				$new_grid_column_style .= $sizing;
				break;
		}
	}

	return $new_grid_column_style;
}

/**
 * Return cells for the specified row.
 *
 * Updates returned cells with the cell id using letters for the column id.
 *
 * @since 1.0.0
 * @since 1.2.0  Update to return cell data type based on column data type attribute.
 * @since 2.0.2  Updates to support WordPress interactivity.
 *
 * @param  array $table_cells All cells for the table
 * @param  int   $row_id Current row id
 * @param  array $table_columns All columns for the table
 * @return array Transformed cells for the current row
 */
function process_cells( $table_cells, $row_id, $table_columns ) {
	$filtered_cells = array_filter(
		$table_cells,
		function ( $v ) use( $row_id ) {
			return $v['row_id'] === $row_id;
		},
		ARRAY_FILTER_USE_BOTH
	);

	$return_cells = array();

	foreach ( $filtered_cells as $cell ) {
		$cell_id = number_to_letter( $cell['column_id'] ) . $cell['row_id'];

		$column_data_type = array(
			'type' => 'general',
		);

		$column_classes = '';

		if ( isset( $table_columns[ $cell['column_id'] - 1 ]['attributes']['columnDataType'] ) ) {
			$column_data_type = $table_columns[ $cell['column_id'] - 1 ]['attributes']['columnDataType'];
		}

		if ( isset( $table_columns[ $cell['column_id'] - 1 ]['classes'] ) ) {
			$column_classes = $table_columns[ $cell['column_id'] - 1 ]['classes'];
		}

		$grid_cell = array_merge(
			$cell,
			array(
				'cell_tag_id'    => get_table_cell_tag_id( $cell['table_id'], $cell_id ),
				'data_type'      => $column_data_type,
				'column_classes' => $column_classes,
			)
		);

		array_push( $return_cells, $grid_cell );
	}
	return $return_cells;
}

/**
 * Return a normalized value used for front-end sorting.
 *
 * @param array  $cell          Processed table cell.
 * @param string $rendered_html Rendered cell HTML.
 *
 * @return bool|float|int|string|null Normalized sort value.
 */
function get_table_cell_sort_value( $cell, $rendered_html ) {
	$data_type = $cell['data_type']['type'] ?? 'general';
	$content   = $cell['content'] ?? '';

	switch ( $data_type ) {
		case 'number':
			$number_value = trim( (string) $content );

			return '' !== $number_value && is_numeric( $number_value )
				? (float) $number_value
				: null;

		case 'date-time':
			$date_value = $cell['attributes']['value']['indexText'] ?? '';

			if ( '' === trim( (string) $date_value ) ) {
				return null;
			}

			$timestamp = strtotime( $date_value );

			return false === $timestamp ? null : $timestamp;

		case 'checkbox':
			if ( is_empty_checkbox_value( $content ) ) {
				return null;
			}

			$format_options = $cell['data_type']['settings']['formatOptions'] ?? array();

			return get_checkbox_checked_state( $content, $format_options );

		default:
			$plain_text = html_entity_decode(
				wp_strip_all_tags( $rendered_html, true ),
				ENT_QUOTES | ENT_HTML5,
				'UTF-8'
			);
			$plain_text = preg_replace( '/\s+/u', ' ', trim( $plain_text ) );

			return '' === $plain_text ? null : $plain_text;
	}
}

/**
 * Return the complete rendered HTML for a table cell.
 *
 * Header cells retain the existing column-header markup. Body cells are
 * rendered according to their column data type.
 *
 * @since 2.0.2
 *
 * @param array  $cell                   Cell data and rendering attributes.
 * @param bool   $is_header              Whether the cell belongs to a header row.
 * @param string $grid_show_inner_lines Whether inner grid lines are displayed.
 * @param string $grid_inner_line_width Width of the inner grid lines.
 * @return string Rendered cell HTML.
 */
function get_rendered_table_cell_html( $cell, $is_header, $grid_show_inner_lines, $grid_inner_line_width ) {
	ob_start();

	if ( $is_header ) {
		?>
		<div id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			role="columnheader"
			class="grid-control__header-cells"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>;">
			<?php echo wp_kses_post( $cell['content'] ); ?>
		</div>
		<?php
	} else {
		switch ( $cell['data_type']['type'] ) {
			case 'general':
				?>
				<div id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
					role="cell"
					class="grid-control__body-cells"
					style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
						--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>">
					<?php echo wp_kses_post( $cell['content'] ); ?>
				</div>
				<?php
				break;
			case 'date-time':
				render_date_time_cell( $cell, $grid_show_inner_lines, $grid_inner_line_width );
				break;
			case 'number':
				render_number_cell( $cell, $grid_show_inner_lines, $grid_inner_line_width );
				break;
			case 'checkbox':
				render_checkbox_cell( $cell, $grid_show_inner_lines, $grid_inner_line_width );
				break;
			case 'link':
				render_link_cell( $cell, $grid_show_inner_lines, $grid_inner_line_width );
				break;
			case 'post':
				render_post_cell( $cell, $grid_show_inner_lines, $grid_inner_line_width );
				break;
		}
	}

	$rendered_html = ob_get_clean();

	return false === $rendered_html ? '' : $rendered_html;
}

/**
 * Return CSS class for banded row formatting if the row should be banded.
 *
 * @since 1.0.0
 *
 * @param  int  $row_id
 * @param  bool $banded_rows Does this table use banded rows?
 * @param  bool $enable_header_row Does this table have a header row?
 * @return string
 */
function get_calculated_classes( $row_id, $banded_rows, $enable_header_row ) {

	$banded_row_offset  = $enable_header_row ? 1 : 0;
	$calculated_classes = '';

	if ( $banded_rows && $banded_row_offset === 0 && $row_id % 2 === 0 ) {
		$calculated_classes .= 'grid-control__body-rows--banded-row ';
	}

	if ( $banded_rows && $banded_row_offset === 1 && $row_id > 1 && ( $row_id + $banded_row_offset ) % 2 === 0 ) {
		$calculated_classes .= 'grid-control__body-rows--banded-row ';
	}

	return $calculated_classes;
}

/**
 * Undocumented function
 *
 * Description - A supplement to the summary, above.  Full sentences.
 *
 * @since x.xx.xx
 * @deprecated x.x.x Use new_function_name()
 * @see Function/method/class relied on
 *
 * @link URL
 * @global [type]  Description
 *
 * @param  [type] $enable_header
 * @return void
 */
function start_grid_row_nbr( $enable_header ) {
	$start_grid_line = 1;
	$start_grid_line = $enable_header ? $start_grid_line + 1 : $start_grid_line;

	return null;
}

function end_grid_row_nbr( $start_grid_line, $row_group, $num_rows, $enable_header, $enable_footer ) {
	$end_grid_line = 0;

	switch ( $row_group ) {
		case 'Header':
			$end_grid_line = 2;
			break;
		case 'Body':
			$end_grid_line = $start_grid_line + $num_rows;
			$end_grid_line = $enable_header ? $end_grid_line - 1 : $end_grid_line;
			$end_grid_line = $enable_header ? $end_grid_line - 1 : $end_grid_line;
			break;
		default:
			error_log( 'Unknown row type' );
	}

	return null;
}

/**
 * Identify whether the border is split (a potentially different style on each side) or
 * flat (the same style on eaach side).
 *
 * @since 1.0.0
 *
 * @param  array $border The current border style
 * @return string The boarder's stype type
 */
function get_border_style_type( $border ) {
	if ( $border ) {
		foreach ( $border as $index => $border_segment ) {
			if ( is_array( $border_segment ) ) {
				return 'split';
			}
		}
		return 'flat';
	}
	return 'unknown';
}

/**
 * Retrieve an attibute for table border styling
 *
 * Description - A supplement to the summary, above.  Full sentences.
 *
 * @since 1.0.0
 *
 * @param  array  $border Table attribute for header border style
 * @param  string $border_location The location for which to get the style (left, top, right, bottom)
 * @param  string $border_attribute Attribute Type (color, stype, width)
 * @param  string $border_type Border is slit vs. flat
 * @return string Css style value
 */
function get_border_style( $border, $border_location, $border_attribute, $border_type ) {
	// lookup and return the style attibute if it is set
	switch ( $border_type ) {
		case 'split':
			if ( isset( $border[ $border_location ][ $border_attribute ] ) ) {
				return $border[ $border_location ][ $border_attribute ];
			}
			break;
		case 'flat':
			if ( isset( $border[ $border_attribute ] ) ) {
				return $border[ $border_attribute ];
			}
			break;
		default:
			switch ( $border_attribute ) {
				case 'color':
					return 'black';
				case 'style':
					return 'solid';
				case 'width':
					return '1px';
			}
	}

	// Return default style attibute none has been set
	switch ( $border_attribute ) {
		case 'color':
			return 'black';
		case 'style':
			return 'solid';
		case 'width':
			return '1px';
	}
}

/**
 * Prepare css classes for html render
 *
 * @since 1.2.4
 *
 * @param  string $cell_classes         css classes assigned at the cell level
 * @param  string $column_classes       css classes assigned at the column level
 * @param  array  $conditional_classes  classes assigned based on condition rules
 * @return string                       classes to assign for render
 */
function get_cell_classes( $cell_classes, $column_classes, $conditional_classes ) {

	$applied_conditional_classes = '';

	foreach ( $conditional_classes as $key => $condition_rule ) {
		switch ( $key ) {
			case 'redNegative':
				$applied_conditional_classes = $condition_rule ? $applied_conditional_classes . ' ' . 'grid-control__body-columns--number-red' : $applied_conditional_classes;
		}
	}

	return $cell_classes . ' ' . $column_classes . $applied_conditional_classes;
}

/**
 * Render Date-Time cell data types
 *
 * @since 1.2.0
 * @since 1.4.7  Add support to output a string only
 *
 *
 * @param  array   $cell                   Cell data and attributes to be rendered
 * @param  string  $grid_show_inner_lines  Show inner grid lines for cell?
 * @param  string  $grid_inner_line_width  Width for inner grid lines if present
 * @param  boolean $content_only           Output formatted content only
 * @return void
 */
function render_date_time_cell( $cell, $grid_show_inner_lines, $grid_inner_line_width, $content_only = false ) {
	$conditional_classes = array();
	// No conditional classes currently exist for date-time

	// Get CSS classes
	$cell_classes        = 'grid-control__body-cells ' . $cell['classes'];
	$cell_render_classes = get_cell_classes( $cell_classes, $cell['column_classes'], $conditional_classes );

	$cell_datetime = '';
	if ( isset( $cell['attributes']['value']['indexText'] ) && '' !== $cell['attributes']['value']['indexText'] ) {
		$cell_datetime = $cell['attributes']['value']['indexText'];
	}

	// Prep for future front end editing.
	$editable = false;

	if ( $editable ) {
		// Front End Edit.
		?>
		<input id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			type=<?php echo esc_attr( $cell['data_type']['settings']['format'] ); ?>
			class="grid-control__body-cells"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>"
			<?php if ( $cell_datetime !== '' ) { ?>
				datetime="<?php echo esc_attr( $cell_datetime ); ?>"
			<?php } ?>
		>
		</input>
		<?php
	} elseif ( $content_only ) {
		echo esc_html( format_display_date( $cell ) );
	} else {
		// Display only.
		?>
		<time id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			role="cell"
			class="<?php echo esc_attr( $cell_render_classes ); ?>"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>"
			<?php if ( $cell_datetime !== '' ) { ?>
				datetime="<?php echo esc_attr( $cell_datetime ); ?>"
			<?php } ?>
		>
			<?php echo esc_html( format_display_date( $cell ) ); ?>
		</time>
		<?php
	}
}

/**
 * Format a cell date for display.
 *
 * Description - The cell contains the data type and date format.  Converts ISO date to
 *               the display format.
 *
 * @since 1.2.0
 *
 * @param  array $cell  Cell data
 * @return string       Formatted date
 */
function format_display_date( $cell ) {
	if ( ! isset( $cell['attributes']['value']['indexText'] ) ||
		$cell['attributes']['value']['indexText'] === '' ) {
		return '';
	}

	if ( $cell['data_type']['settings']['format'] === 'date' ) {
		return gmdate( 'n/j/Y', strtotime( $cell['attributes']['value']['indexText'] ) );
	}
	if ( $cell['data_type']['settings']['format'] === 'time' ) {
		return gmdate( 'g:i a', strtotime( $cell['attributes']['value']['indexText'] ) );
	}
	if ( $cell['data_type']['settings']['format'] === 'datetime-local' ) {
		return gmdate( 'n/j/Y g:i a', strtotime( $cell['attributes']['value']['indexText'] ) );
	}
	return '';
}

/**
 * Render number cell data types
 *
 * @since 1.2.4
 * @since 1.4.7  Add support to output a string only
 *
 * @param  array   $cell                   Cell data and attributes to be rendered
 * @param  string  $grid_show_inner_lines  Show inner grid lines for cell?
 * @param  string  $grid_inner_line_width  Width for inner grid lines if present
 * @param  boolean $content_only           Output formatted content only
 * @return void
 */
function render_number_cell( $cell, $grid_show_inner_lines, $grid_inner_line_width, $content_only = false ) {
	$conditional_classes = array();

	// Build array conditions
	$red_negative = false;
	if ( $cell['data_type']['settings']['formatOptions']['redNegative'] && (float) $cell['content'] < 0 ) {
		$red_negative = true;
	}
	$conditional_classes['redNegative'] = $red_negative;

	// Get CSS classes
	$cell_classes        = 'grid-control__body-cells ' . $cell['classes'];
	$cell_render_classes = get_cell_classes( $cell_classes, $cell['column_classes'], $conditional_classes );

	// Prep for future front end editing.
	$editable = false;
	if ( $editable ) {
		// Front End Edit.
		?>
		<input id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			type=<?php echo esc_attr( $cell['data_type']['settings']['format'] ); ?>
			class="grid-control__body-cells"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>"
			value="<?php echo esc_attr( $cell['content'] ); ?>">
		</input>
		<?php
	} elseif ( $content_only ) {
		echo esc_html( format_display_number( $cell ) );
	} else {
		// Display only.
		?>
		<data id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			role="cell"
			class=" <?php echo esc_attr( $cell_render_classes ); ?>"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>"
			value=<?php echo esc_attr( $cell['content'] ); ?>
		>
			<?php echo esc_html( format_display_number( $cell ) ); ?>
		</data>
		<?php
	}
}

/**
 * Format a cell numeric for display.
 *
 * Description - The cell contains the data type and number format.  Applies formatting
 *               rules and returns a formatted string representation of the number.
 *
 * @since 1.2.4
 *
 * @param  array $cell  Cell data
 * @return string       Formatted number
 */
function format_display_number( $cell ) {
	if ( ! isset( $cell['attributes']['value']['indexText'] ) ||
		$cell['attributes']['value']['indexText'] === '' ) {
		return '';
	}

	$number_format         = $cell['data_type']['settings']['format'];
	$number_format_options = $cell['data_type']['settings']['formatOptions'];
	$number_value          = $cell['attributes']['value']['indexText'];

	// Bail early if cell value is not numeric.
	if ( ! is_numeric( $number_value ) ) {
		return $number_value;
	}

	$number_style = '';
	switch ( $number_format ) {
		case 'number':
			$number_style = NumberFormatter::DECIMAL;
			break;
		case 'integer':
			$number_style = NumberFormatter::DECIMAL;
			break;
		case 'percent':
			$number_style = NumberFormatter::PERCENT;
			break;
		case 'currency':
			$number_style = NumberFormatter::CURRENCY;
			break;
	}

	$formatted_number  = new NumberFormatter( 'en_US', $number_style );
	$decimal_pattern   = '';
	$integer_pattern   = '0';
	$negative_brackets = false;
	$currency_format   = false;

	foreach ( $number_format_options as $option => $value ) {
		switch ( $option ) {
			case 'decimalPlaces':
				if ( $value > 0 ) {
					$decimal_pattern = str_repeat( '0', $value );
				}
				break;
			case 'showCurrencySymbol':
				$currency_format = $value;
				break;
			case 'thousandSeparator':
				if ( $value ) {
					$integer_pattern = '#,##0';
				}
				break;
			case 'bracketNegative':
				if ( $value ) {
					$negative_brackets = true;
				}
				break;
		}
	}

	if ( $currency_format ) {
		$integer_pattern = '¤' . $integer_pattern;
	}

	$number_positive_pattern = $decimal_pattern ? $integer_pattern . '.' . $decimal_pattern : $integer_pattern;

	if ( $number_format === 'percent' ) {
		$number_positive_pattern .= '%';
	}

	if ( $negative_brackets ) {
		$number_negative_pattern = '(' . $number_positive_pattern . ')';
	} else {
		$number_negative_pattern = '-' . $number_positive_pattern;
	}

	$number_pattern = $number_positive_pattern . ';' . $number_negative_pattern;
	$formatted_number->setPattern( $number_pattern );

	if ( $currency_format ) {
		return $formatted_number->formatCurrency( $number_value, 'USD' );
	} else {
		return $formatted_number->format( $number_value );
	}
}

/**
 * Render Checkbox cell data types
 *
 * @since 1.4.3
 * @since 1.4.7  Add support to output a string only
 *
 * @param  array   $cell                   Cell data and attributes to be rendered
 * @param  string  $grid_show_inner_lines  Show inner grid lines for cell?
 * @param  string  $grid_inner_line_width  Width for inner grid lines if present
 * @param  boolean $content_only           Output formatted content only
 * @return void
 */
function render_checkbox_cell( $cell, $grid_show_inner_lines, $grid_inner_line_width, $content_only = false ) {
	$format_options      = $cell['data_type']['settings']['formatOptions'] ?? array();
	$should_hide         = should_hide_checkbox( $cell['content'], $format_options );
	$conditional_classes = array();
	$cell_classes        = 'grid-control__body-cells grid-control__body-cells--checkbox ' . $cell['classes'];
	$cell_render_classes = get_cell_classes( $cell_classes, $cell['column_classes'], $conditional_classes );

	if ( $should_hide ) {
		$cell_render_classes .= ' grid-control__body-cells--checkbox-hidden';
	}

	$conditional_classes = array();

	// Prep for future front end editing.
	$editable = false;
	if ( $editable ) {
		// Front End Edit.
		?>
		<div id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			role="cell"
			class="<?php echo esc_attr( trim( $cell_render_classes ) ); ?>"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>"
		>
			<?php echo format_display_checkbox( $cell ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		</div>
		<?php
	} elseif ( $content_only ) {
		echo esc_html( format_display_checkbox( $cell ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	} else {
		// Display only.
		?>
		<div id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			role="cell"
			class="<?php echo esc_attr( trim( $cell_render_classes ) ); ?>"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>"
		>
			<?php echo format_display_checkbox( $cell ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		</div>
		<?php
	}
}

/**
 * Format a checkbox cell for display.
 *
 * Description - The cell contains the checkbox variant and format options.
 *               Returns safe markup for standard, icon, or freeform display.
 *
 * @since 1.4.3
 *
 * @param  array $cell  Cell data
 * @return string       Formatted checkbox markup
 */
function format_display_checkbox( $cell ) {
	$checkbox_format         = $cell['data_type']['settings']['format'] ?? 'standard';
	$checkbox_format_options = $cell['data_type']['settings']['formatOptions'] ?? array();
	$checkbox_value          = $cell['content'];

	if ( should_hide_checkbox( $checkbox_value, $checkbox_format_options ) ) {
		return '';
	}

	switch ( $checkbox_format ) {
		case 'standard':
		case 'toggle':
		case 'icon':
		case 'freeform':
			$is_checked = get_checkbox_checked_state( $checkbox_value, $checkbox_format_options );
			return get_checkbox_control_markup( $is_checked, $checkbox_format );
		default:
			return '';
	}
}

/**
 * Determine whether a checkbox value should be treated as empty.
 *
 * @since 1.4.3
 *
 * @param mixed $value Raw checkbox value.
 * @return bool
 */
function is_empty_checkbox_value( $value ) {
	return '' === $value || null === $value;
}

/**
 * Resolve a checkbox value to a checked state.
 *
 * Mirrors the editor-side checkbox normalization for standard, icon, and
 * freeform checkbox variants.
 *
 * @since 1.4.3
 *
 * @param mixed $value          Raw checkbox value.
 * @param array $format_options Checkbox format options.
 * @return bool
 */
function get_checkbox_checked_state( $value, $format_options = array() ) {
	$normalized_value = is_string( $value ) ? strtolower( trim( $value ) ) : $value;

	if ( true === $normalized_value || 'true' === $normalized_value || 1 === $normalized_value || '1' === $normalized_value ) {
		return true;
	}

	if ( false === $normalized_value || 'false' === $normalized_value || 0 === $normalized_value || '0' === $normalized_value ) {
		return false;
	}

	return ! empty( $format_options['defaultToChecked'] ) && is_empty_checkbox_value( $value );
}

/**
 * Determine whether the checkbox control should be hidden for an empty value.
 *
 * @since 1.4.3
 *
 * @param mixed $value          Raw checkbox value.
 * @param array $format_options Checkbox format options.
 * @return bool
 */
function should_hide_checkbox( $value, $format_options = array() ) {
	return ! empty( $format_options['hideIfEmpty'] ) && is_empty_checkbox_value( $value );
}

/**
 * Return the rendered checkbox control markup.
 *
 * @since 1.4.3
 *
 * @param bool   $checked Checkbox checked state.
 * @param string $variant Checkbox variant.
 * @return string
 */
function get_checkbox_control_markup( $checked, $variant ) {
	$images         = get_image_urls();
	$checkbox_label = $checked ? __( 'Checked', 'dynamic-table-blocks' ) : __( 'Unchecked', 'dynamic-table-blocks' );

	switch ( $variant ) {
		case 'standard':
			ob_start();
			?>
			<span class="grid-control__checkbox-control grid-control__checkbox-control--static">
				<input
					class="grid-control__checkbox-input"
					type="checkbox"
					aria-label="<?php echo esc_attr( $checkbox_label ); ?>"
					tabindex="-1"
					<?php checked( $checked ); ?>
				/>
			</span>
			<?php
			return ob_get_clean();
		case 'toggle':
			ob_start();
			?>
			<span
				class="grid-control__toggle-control grid-control__checkbox-control--static components-form-toggle<?php echo $checked ? ' is-checked' : ''; ?>"
				role="switch"
				aria-label="<?php echo esc_attr( $checkbox_label ); ?>"
				aria-checked="<?php echo $checked ? 'true' : 'false'; ?>"
			>
				<input
					class="components-form-toggle__input"
					type="checkbox"
					tabindex="-1"
					aria-hidden="true"
					<?php checked( $checked ); ?>
				/>
				<span class="components-form-toggle__track" aria-hidden="true"></span>
				<span class="components-form-toggle__thumb" aria-hidden="true"></span>
			</span>
			<?php
			return ob_get_clean();

			case 'icon':
		case 'freeform':
			$icon_key = $checked
				? ( 'freeform' === $variant ? 'checkboxFreeformChecked' : 'checkboxIconChecked' )
				: ( 'freeform' === $variant ? 'checkboxFreeformUnchecked' : 'checkboxIconUnchecked' );

			$size = 24;
			if ( $variant === 'freeform' ) {
				$base_size = 52;
				$scale = 0.6;
				$size = $base_size * $scale;
			}

			ob_start();
			?>
			<button
				type="button"
				class="grid-control__checkbox-button"
				aria-label="<?php echo esc_attr( $checkbox_label ); ?>"
				disabled
			>
				<img
					class="grid-control__checkbox-icon grid-control__checkbox-icon--<?php echo esc_attr( $variant ); ?>"
					src="<?php echo esc_url( $images[ $icon_key ] ); ?>"
					alt="<?php echo esc_attr( $checkbox_label ); ?>"
					width="<?php echo esc_attr( $size ); ?>"
					height="<?php echo esc_attr( $size ); ?>"
				/>
			</button>
			<?php
				return ob_get_clean();
	}
	return '';
}

/**
 * Render LInk cell data types
 *
 * @since 1.4.6
 * @since 1.4.7  Add support to output a string only
 *
 * @param  array   $cell                   Cell data and attributes to be rendered
 * @param  string  $grid_show_inner_lines  Show inner grid lines for cell?
 * @param  string  $grid_inner_line_width  Width for inner grid lines if present
 * @param  boolean $content_only           Output formatted content only
 * @return void
 */
function render_link_cell( $cell, $grid_show_inner_lines, $grid_inner_line_width, $content_only = false ) {
	// $format_options      = $cell['data_type']['settings']['formatOptions'] ?? array();
	$conditional_classes = array();
	$cell_classes        = 'grid-control__body-cells ' . $cell['classes'];
	$cell_render_classes = get_cell_classes( $cell_classes, $cell['column_classes'], $conditional_classes );

	$conditional_classes = array();

	// Prep for future front end editing.
	$editable = false;
	if ( $editable ) {
		// Front End Edit.
		?>
		<div id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			role="cell"
			class="<?php echo esc_attr( trim( $cell_render_classes ) ); ?>"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>"
		>
			<?php echo ( $cell['content'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		</div>
		<?php
	} elseif ( $content_only ) {
		echo ( $cell['content'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	} else {
		// Display only.
		?>
		<div id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			role="cell"
			class="<?php echo esc_attr( trim( $cell_render_classes ) ); ?>"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>"
		>
			<?php echo ( $cell['content'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		</div>
		<?php
	}
}

/**
 * Render Post cell data types
 *
 * @since 1.4.10
 * @since 1.5.0   Add support for multiple display options
 *
 * @param  array   $cell                   Cell data and attributes to be rendered
 * @param  string  $grid_show_inner_lines  Show inner grid lines for cell?
 * @param  string  $grid_inner_line_width  Width for inner grid lines if present
 * @param  boolean $content_only           Output formatted content only
 * @return void
 */
function render_post_cell( $cell, $grid_show_inner_lines, $grid_inner_line_width, $content_only = false ) {
	// $format_options      = $cell['data_type']['settings']['formatOptions'] ?? array();
	$conditional_classes = array();
	$cell_classes        = 'grid-control__body-cells ' . $cell['classes'];
	$cell_render_classes = get_cell_classes( $cell_classes, $cell['column_classes'], $conditional_classes );

	$conditional_classes = array();

	// Prep for future front end editing.
	$editable = false;
	if ( $editable ) {
		// Front End Edit.
		?>
		<div id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			role="cell"
			class="<?php echo esc_attr( trim( $cell_render_classes ) ); ?>"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>"
		>
			<?php echo ( $cell['content'] ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
		</div>
		<?php
	} elseif ( $content_only ) {
		format_post_cell( $cell );
	} else {
		// Display only.
		?>
		<div id="<?php echo esc_attr( $cell['cell_tag_id'] ); ?>"
			role="cell"
			class="<?php echo esc_attr( trim( $cell_render_classes ) ); ?>"
			style="--showGridLines: <?php echo esc_attr( $grid_show_inner_lines ); ?>;
				--gridLineWidth: <?php echo esc_attr( $grid_inner_line_width ); ?>"
		>
			<?php format_post_cell($cell); ?>
		</div>
		<?php
	}
}
