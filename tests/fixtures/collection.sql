CREATE TABLE test_dtbk_tables (
    id INTEGER PRIMARY KEY,
    post_id INTEGER NOT NULL,
    table_name TEXT NOT NULL,
    status TEXT NOT NULL,
    attributes TEXT NOT NULL
);
CREATE TABLE test_dtbk_table_rows (table_id INTEGER NOT NULL);
CREATE TABLE test_dtbk_table_columns (table_id INTEGER NOT NULL);
