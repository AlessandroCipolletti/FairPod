CREATE TABLE episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  script_text TEXT NOT NULL DEFAULT '',
  cover_image_path TEXT,
  timeline_json TEXT NOT NULL DEFAULT '[]',
  eq_json TEXT NOT NULL DEFAULT '{"preset":"flat"}',
  master_timeline_json TEXT,
  master_eq_json TEXT,
  final_audio_path TEXT,
  final_video_path TEXT,
  youtube_video_id TEXT,
  youtube_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  seq INTEGER NOT NULL DEFAULT 1,
  label TEXT,
  file_path TEXT NOT NULL,
  mime TEXT,
  duration_ms INTEGER,
  source TEXT,
  prompt TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (episode_id) REFERENCES episodes(id) ON DELETE CASCADE
);

CREATE INDEX idx_assets_episode ON assets (episode_id, kind, seq);
