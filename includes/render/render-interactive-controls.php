<?php
/**
 * Functions that render the table body based on the render mode.
 *
 * @since 1.4.7
 */
namespace DynamicTableBlocks;

// Exit if accessed directly.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Add front-end view metadata to table columns.
 *
 * The stable column reference identifies a column while its position changes.
 * The persisted column ID remains the source coordinate used to find cells.
 *
 * @since 2.0.2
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
 * @since 2.0.2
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
 * @since 2.0.2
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
 * @since 2.0.2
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
 * @since 2.0.2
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
 * @since 2.0.2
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
 * @since 2.0.2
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
 * @since 2.0.2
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
 * Build Site Content filter choices from resolved posts in the table body.
 *
 * @since 2.0.3
 *
 * @param array $cells     Rendered table cells with resolved external post data.
 * @param array $body_rows Table body rows.
 * @return array Post choices keyed by column ID.
 */
function get_interactive_post_filter_choices( $cells, $body_rows ) {
	$body_row_ids = array_fill_keys( array_column( $body_rows, 'row_id' ), true );
	$choices      = array();

	foreach ( $cells as $cell ) {
		if ( ! isset( $body_row_ids[ $cell['row_id'] ] ) || 'post' !== ( $cell['data_type']['type'] ?? '' ) ) {
			continue;
		}

		$value     = $cell['attributes']['value'] ?? array();
		$canonical = $value['canonical'] ?? array();
		$post      = $value['externalData']['post'] ?? array();
		$post_id   = (int) ( $canonical['postId'] ?? 0 );
		$post_type = $canonical['postType'] ?? '';
		$column_id = $cell['column_id'];

		if (
			$post_id <= 0 ||
			'' === $post_type ||
			$post_id !== (int) ( $post['id'] ?? 0 ) ||
			$post_type !== ( $post['type'] ?? '' ) ||
			'publish' !== ( $post['status'] ?? '' ) ||
			isset( $choices[ $column_id ][ $post_id ] )
		) {
			continue;
		}

		$title = html_to_index_text( (string) ( $post['title']['rendered'] ?? '' ) );
		if ( '' === $title ) {
			/* translators: %d: Post ID. */
			$title = sprintf( __( 'Untitled (ID %d)', 'dynamic-table-blocks' ), $post_id );
		}

		$choices[ $column_id ][ $post_id ] = array(
			'id'    => $post_type . ':' . $post_id,
			'label' => $title,
		);
	}

	foreach ( $choices as $column_id => $column_choices ) {
		$title_counts = array_count_values( array_column( $column_choices, 'label' ) );

		foreach ( $column_choices as $post_id => $choice ) {
			if ( $title_counts[ $choice['label'] ] > 1 ) {
				/* translators: %1$s: Post title. %2$d: Post ID. */
				$choices[ $column_id ][ $post_id ]['label'] = sprintf( __( '%1$s (ID %2$d)', 'dynamic-table-blocks' ), $choice['label'], $post_id );
			}
		}

		$choices[ $column_id ] = array_values( $choices[ $column_id ] );
	}

	return $choices;
}

/**
 * Return the labels and conditions for the front-end column filter controls.
 *
 * @since 2.0.3
 *
 * @return array Filter labels and condition definitions for the Interactivity API.
 */
function get_interactive_filter_state() {
	return array(
		/* translators: %s: Column name. */
		'filterTitle'            => __( 'Filter for %s', 'dynamic-table-blocks' ),
		'filterValueLabels'      => array(
			'value'     => __( 'Value', 'dynamic-table-blocks' ),
			'minimum'   => __( 'Minimum', 'dynamic-table-blocks' ),
			'maximum'   => __( 'Maximum', 'dynamic-table-blocks' ),
			'startDate' => __( 'Start date', 'dynamic-table-blocks' ),
			'endDate'   => __( 'End date', 'dynamic-table-blocks' ),
		),
		'checkboxFilterChoices'  => array(
			array(
				'id'    => 'true',
				'label' => __( 'True', 'dynamic-table-blocks' ),
			),
			array(
				'id'    => 'false',
				'label' => __( 'False', 'dynamic-table-blocks' ),
			),
		),
		'selectFilterConditions' => array(
			array(
				'id'      => 'is',
				'label'   => __( 'is', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. %2$s: Selected values. */
				'summary' => __( '%1$s is %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'not-equal-to',
				'label'   => __( 'not equal to', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. %2$s: Selected values. */
				'summary' => __( '%1$s is not equal to %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'is-empty',
				'label'   => __( 'is empty', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. */
				'summary' => __( '%1$s is empty', 'dynamic-table-blocks' ),
			),
		),
		'textFilterConditions'   => array(
			array(
				'id'      => 'contains',
				'label'   => __( 'contains', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. %2$s: Filter value. */
				'summary' => __( '%1$s contains %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'begins-with',
				'label'   => __( 'begins with', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. %2$s: Filter value. */
				'summary' => __( '%1$s begins with %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'not-equal-to',
				'label'   => __( 'not equal to', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. %2$s: Filter value. */
				'summary' => __( '%1$s is not equal to %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'is-empty',
				'label'   => __( 'is empty', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. */
				'summary' => __( '%1$s is empty', 'dynamic-table-blocks' ),
			),
		),
		'numberFilterConditions' => array(
			array(
				'id'      => 'equals',
				'label'   => '=',
				/* translators: %1$s: Column name. %2$s: Filter value. */
				'summary' => __( '%1$s = %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'not-equal-to',
				'label'   => '<>',
				/* translators: %1$s: Column name. %2$s: Filter value. */
				'summary' => __( '%1$s <> %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'greater-than-or-equal',
				'label'   => '>=',
				/* translators: %1$s: Column name. %2$s: Filter value. */
				'summary' => __( '%1$s >= %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'less-than-or-equal',
				'label'   => '<=',
				/* translators: %1$s: Column name. %2$s: Filter value. */
				'summary' => __( '%1$s <= %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'between',
				'label'   => __( 'between', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. %2$s: Minimum value. %3$s: Maximum value. */
				'summary' => __( '%1$s is between %2$s and %3$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'is-empty',
				'label'   => __( 'is empty', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. */
				'summary' => __( '%1$s is empty', 'dynamic-table-blocks' ),
			),
		),

		'dateFilterConditions'   => array(
			array(
				'id'      => 'is-on',
				'label'   => __( 'is on', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. %2$s: Filter date. */
				'summary' => __( '%1$s is on %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'is-on-or-after',
				'label'   => __( 'is on or after', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. %2$s: Filter date. */
				'summary' => __( '%1$s is on or after %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'is-on-or-before',
				'label'   => __( 'is on or before', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. %2$s: Filter date. */
				'summary' => __( '%1$s is on or before %2$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'between',
				'label'   => __( 'between', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. %2$s: Start date. %3$s: End date. */
				'summary' => __( '%1$s is between %2$s and %3$s', 'dynamic-table-blocks' ),
			),
			array(
				'id'      => 'is-empty',
				'label'   => __( 'is empty', 'dynamic-table-blocks' ),
				/* translators: %1$s: Column name. */
				'summary' => __( '%1$s is empty', 'dynamic-table-blocks' ),
			),
		),
	);
}

/**
 * Render the selectable column menu options.
 *
 * @since 2.0.2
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
								data-wp-bind--checked="state.isCurrentColumnHidden"
								data-wp-bind--disabled="state.isLastVisibleColumn"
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
 * Render the column filter menu.
 *
 * @since 2.0.3
 *
 * @param string $filter_popover_id The ID used by the toolbar button.
 * @return void
 */
function render_interactive_filter_menu( $filter_popover_id ) {
	?>
	<div
		id="<?php echo esc_attr( $filter_popover_id ); ?>"
		class="grid-control__popover grid-control__popover--menu"
		popover
	>
		<div class="grid-control__column-preferences-header">
			<strong class="grid-control__column-preferences-title">
				<?php esc_html_e( 'Filter by column', 'dynamic-table-blocks' ); ?>
			</strong>
			<button
				type="button"
				class="grid-control__popover-close"
				aria-label="<?php esc_attr_e( 'Close filters', 'dynamic-table-blocks' ); ?>"
				popovertarget="<?php echo esc_attr( $filter_popover_id ); ?>"
				popovertargetaction="hide"
			>
				<span aria-hidden="true">&times;</span>
			</button>
		</div>
		<div class="grid-control__filter-summary" data-wp-bind--hidden="!state.hasFilterRules" hidden>
			<ul
				class="grid-control__filter-rules"
				aria-label="<?php esc_attr_e( 'Active filters', 'dynamic-table-blocks' ); ?>"
			>
				<template
					data-wp-each--filter="context.filterView.rules"
					data-wp-each-key="context.filter.columnRef"
				>
					<li data-wp-text="context.filter.summary"></li>
				</template>
			</ul>
			<button
				type="button"
				class="grid-control__action-button grid-control__filter-button"
				data-wp-on--click="actions.removeAllColumnFilters"
			>
				<?php esc_html_e( 'Remove all', 'dynamic-table-blocks' ); ?>
			</button>
		</div>
		<ul
			class="grid-control__column-menu"
			aria-label="<?php esc_attr_e( 'Columns for filtering', 'dynamic-table-blocks' ); ?>"
		>
			<template
				data-wp-each--column="state.orderedColumns"
				data-wp-each-key="context.column.column_ref"
			>
				<li class="grid-control__column-menu-item grid-control__filter-column">
					<span
						class="grid-control__column-menu-label"
						data-wp-text="context.column.view.label"
					></span>
					<span class="grid-control__column-menu-controls">
						<button
							type="button"
							class="grid-control__action-button"
							aria-label="<?php esc_attr_e( 'Add filter', 'dynamic-table-blocks' ); ?>"
							data-wp-bind--disabled="!state.columnFilterType"
							data-wp-bind--hidden="state.hasColumnFilter"
							data-wp-on--click="actions.openColumnFilter"
							disabled
						>
							<?php echo wp_get_icon( 'core-admin/plus', array( 'size' => 20 ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- WordPress core icon markup. ?>
						</button>
						<button
							type="button"
							class="grid-control__action-button grid-control__filter-edit"
							aria-label="<?php esc_attr_e( 'Edit filter', 'dynamic-table-blocks' ); ?>"
							data-wp-bind--title="state.columnFilterSummary"
							data-wp-bind--hidden="!state.hasColumnFilter"
							data-wp-on--click="actions.openColumnFilter"
							hidden
						>
							<?php echo wp_get_icon( 'core-admin/funnel', array( 'size' => 20 ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- WordPress core icon markup. ?>
						</button>
						<button
							type="button"
							class="grid-control__action-button"
							aria-label="<?php esc_attr_e( 'Remove filter', 'dynamic-table-blocks' ); ?>"
							data-wp-bind--hidden="!state.hasColumnFilter"
							data-wp-on--click="actions.removeColumnFilter"
							hidden
						>
							<?php echo wp_get_icon( 'core-admin/trash', array( 'size' => 20 ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- WordPress core icon markup. ?>
						</button>
					</span>
				</li>
			</template>
		</ul>
	</div>
	<?php
}

/**
 * Render the shared column filter dialog.
 *
 * @since 2.0.3
 *
 * @param string $filter_dialog_title_id The ID used to label the dialog.
 * @return void
 */
function render_interactive_filter_dialog( $filter_dialog_title_id ) {
	?>
	<dialog
		class="grid-control__filter-dialog"
		data-wp-on--close="actions.focusFilterToolbar"
		aria-labelledby="<?php echo esc_attr( $filter_dialog_title_id ); ?>"
	>
		<div class="grid-control__column-preferences-header">
			<h2
				id="<?php echo esc_attr( $filter_dialog_title_id ); ?>"
				class="grid-control__column-preferences-title"
				data-wp-text="state.filterDialogTitle"
			></h2>
			<button
				type="button"
				class="grid-control__popover-close"
				aria-label="<?php esc_attr_e( 'Close filter form', 'dynamic-table-blocks' ); ?>"
				data-wp-on--click="actions.closeColumnFilter"
			>
				<span aria-hidden="true">&times;</span>
			</button>
		</div>
		<form
			class="grid-control__filter-form"
			method="dialog"
			data-wp-on--submit="actions.saveColumnFilter"
		>
			<label class="grid-control__filter-field">
				<span><?php esc_html_e( 'Filter condition', 'dynamic-table-blocks' ); ?></span>
				<select
					data-wp-on--change="actions.setColumnFilterCondition"
					required
					autofocus
				>
					<option value="" data-wp-bind--selected="!context.filterView.draft.condition">
						<?php esc_html_e( 'Select a condition', 'dynamic-table-blocks' ); ?>
					</option>
					<template data-wp-each--condition="state.filterConditions" data-wp-each-key="context.condition.id">
						<option
							data-wp-bind--value="context.condition.id"
							data-wp-bind--selected="state.isFilterConditionSelected"
							data-wp-text="context.condition.label"
						></option>
					</template>
				</select>
			</label>
			<label class="grid-control__filter-field" data-wp-bind--hidden="!state.needsFilterInput" hidden>
				<span data-wp-text="state.filterValueLabel"></span>
				<input
					type="text"
					data-wp-bind--type="state.filterInputType"
					data-wp-bind--step="state.filterInputStep"
					data-wp-bind--value="context.filterView.draft.value"
					data-wp-bind--required="state.needsFilterInput"
					data-wp-bind--disabled="!state.needsFilterInput"
					data-wp-on--input="actions.setColumnFilterValue"
				/>
			</label>
			<label class="grid-control__filter-field" data-wp-bind--hidden="!state.needsFilterRangeEnd" hidden>
				<span data-wp-text="state.filterRangeEndLabel"></span>
				<input
					type="text"
					data-wp-bind--type="state.filterInputType"
					data-wp-bind--step="state.filterInputStep"
					data-wp-bind--min="context.filterView.draft.value"
					data-wp-bind--value="context.filterView.draft.rangeEnd"
					data-wp-bind--required="state.needsFilterRangeEnd"
					data-wp-bind--disabled="!state.needsFilterRangeEnd"
					data-wp-on--input="actions.setColumnFilterRangeEnd"
				/>
			</label>
			<fieldset class="grid-control__filter-choice-field" data-wp-bind--hidden="!state.needsFilterChoices" hidden>
				<legend><?php esc_html_e( 'Values', 'dynamic-table-blocks' ); ?></legend>
				<label class="grid-control__filter-field" data-wp-bind--hidden="!state.isPostFilter" hidden>
					<span><?php esc_html_e( 'Search posts', 'dynamic-table-blocks' ); ?></span>
					<input
						type="search"
						data-wp-bind--value="context.filterView.draft.search"
						data-wp-on--input="actions.setColumnFilterSearch"
					/>
				</label>
				<ul class="grid-control__filter-choice-list" data-wp-bind--hidden="!state.hasVisibleFilterChoices">
					<template data-wp-each--choice="state.visibleFilterChoices" data-wp-each-key="context.choice.id">
						<li>
							<label class="grid-control__column-submenu-checkbox">
								<input
									type="checkbox"
									class="grid-control__column-submenu-checkbox-input"
									data-wp-bind--value="context.choice.id"
									data-wp-bind--checked="state.isFilterChoiceSelected"
									data-wp-on--change="actions.toggleColumnFilterChoice"
								/>
								<span data-wp-text="context.choice.label"></span>
							</label>
						</li>
					</template>
				</ul>
				<p data-wp-bind--hidden="state.hasVisibleFilterChoices" hidden>
					<?php esc_html_e( 'No matching posts.', 'dynamic-table-blocks' ); ?>
				</p>
			</fieldset>
			<div class="grid-control__filter-form-actions">
				<button
					type="submit"
					class="grid-control__action-button grid-control__filter-button"
					data-wp-bind--disabled="!state.canSaveColumnFilter"
					disabled
				>
					<?php esc_html_e( 'Filter', 'dynamic-table-blocks' ); ?>
				</button>
				<button
					type="button"
					class="grid-control__action-button grid-control__filter-button"
					data-wp-bind--disabled="!state.hasDraftColumnFilter"
					data-wp-on--click="actions.removeColumnFilter"
					disabled
				>
					<?php esc_html_e( 'Remove Filter', 'dynamic-table-blocks' ); ?>
				</button>
			</div>
		</form>
	</dialog>
	<?php
}
