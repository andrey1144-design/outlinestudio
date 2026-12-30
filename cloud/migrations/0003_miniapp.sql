CREATE TABLE IF NOT EXISTS miniapp_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS view_origins (chat_id TEXT NOT NULL, ephemeral_id INTEGER NOT NULL, user_id INTEGER NOT NULL, project_id TEXT NOT NULL, document TEXT NOT NULL, PRIMARY KEY(chat_id,ephemeral_id,user_id));
