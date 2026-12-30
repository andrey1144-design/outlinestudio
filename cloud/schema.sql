CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS callbacks (data TEXT PRIMARY KEY, project_id TEXT NOT NULL, button_id TEXT NOT NULL, target_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS media (key TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS publications (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, chat_id TEXT NOT NULL, message_id INTEGER NOT NULL, created_at TEXT NOT NULL, UNIQUE(chat_id,message_id));
CREATE TABLE IF NOT EXISTS origins (chat_id TEXT NOT NULL, ephemeral_id INTEGER NOT NULL, user_id INTEGER NOT NULL, project_id TEXT NOT NULL, PRIMARY KEY(chat_id,ephemeral_id,user_id));
CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY, state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS media_chunks (key TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(key,part));
CREATE TABLE IF NOT EXISTS miniapp_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS view_origins (chat_id TEXT NOT NULL, ephemeral_id INTEGER NOT NULL, user_id INTEGER NOT NULL, project_id TEXT NOT NULL, document TEXT NOT NULL, PRIMARY KEY(chat_id,ephemeral_id,user_id));
