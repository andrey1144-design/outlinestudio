CREATE TABLE IF NOT EXISTS telegram_media (bot_id TEXT NOT NULL, src TEXT NOT NULL, file_id TEXT NOT NULL, PRIMARY KEY(bot_id,src));
