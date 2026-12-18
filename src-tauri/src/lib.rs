use tauri::Manager;

mod db;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Native save/open dialogs grant the selected path to the fs scope,
        // which lets the webview write backups/CSV and read backup files on
        // desktop and Android (SAF content URIs) without broad fs access.
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            // The Rust bridge owns the only SQLite pool: it runs migrations,
            // serves app statements/transactions and backs up/restores the file.
            let config_dir = app.path().app_config_dir()?;
            let pool = tauri::async_runtime::block_on(db::open_pool(&config_dir))?;
            app.manage(db::DbState::new(pool, config_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::execute_statement,
            db::execute_transaction,
            db::begin_transaction,
            db::execute_transaction_statement,
            db::commit_transaction,
            db::rollback_transaction,
            db::create_database_backup,
            db::restore_database_backup,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CajaTi POS");
}
