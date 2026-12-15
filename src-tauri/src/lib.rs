use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

mod db;

const INITIAL_SCHEMA: &str = include_str!("../migrations/0000_initial.sql");

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![Migration {
        version: 1,
        description: "initial_schema",
        sql: INITIAL_SCHEMA,
        kind: MigrationKind::Up,
    }];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:cajati.sqlite", migrations)
                .build(),
        )
        .setup(|app| {
            // `tauri-plugin-sql` stores `sqlite:cajati.sqlite` under the same
            // app config dir; both pools must point at the same file.
            let config_dir = app.path().app_config_dir()?;
            let pool = tauri::async_runtime::block_on(db::open_pool(&config_dir))?;
            app.manage(db::DbState::new(pool));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::execute_transaction,
            db::begin_transaction,
            db::execute_transaction_statement,
            db::commit_transaction,
            db::rollback_transaction,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CajaTi POS");
}
