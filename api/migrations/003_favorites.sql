ALTER TABLE assets ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0;

CREATE TABLE assets_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_id INTEGER,
  kind TEXT NOT NULL,
  seq INTEGER NOT NULL DEFAULT 1,
  label TEXT,
  file_path TEXT NOT NULL,
  mime TEXT,
  duration_ms INTEGER,
  source TEXT,
  prompt TEXT,
  created_at TEXT NOT NULL,
  transcript_text TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0
);

INSERT INTO assets_new (
  id, episode_id, kind, seq, label, file_path, mime, duration_ms, source, prompt, created_at, transcript_text, is_favorite
)
SELECT
  id, episode_id, kind, seq, label, file_path, mime, duration_ms, source, prompt, created_at, transcript_text, is_favorite
FROM assets;

DROP TABLE assets;

ALTER TABLE assets_new RENAME TO assets;

CREATE INDEX idx_assets_episode ON assets (episode_id, kind, seq);

CREATE TABLE episode_assets (
  episode_id INTEGER NOT NULL,
  asset_id INTEGER NOT NULL,
  PRIMARY KEY (episode_id, asset_id),
  FOREIGN KEY (episode_id) REFERENCES episodes(id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE
);

INSERT INTO episode_assets (episode_id, asset_id)
SELECT episode_id, id FROM assets WHERE episode_id IS NOT NULL;

CREATE INDEX idx_episode_assets_asset ON episode_assets (asset_id);
