ALTER TABLE episode_assets ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

WITH ordered AS (
  SELECT
    ea.episode_id AS episode_id,
    ea.asset_id AS asset_id,
    ROW_NUMBER() OVER (
      PARTITION BY ea.episode_id
      ORDER BY
        CASE a.kind
          WHEN 'take' THEN 1
          WHEN 'performance' THEN 2
          WHEN 'music' THEN 3
          WHEN 'sfx' THEN 4
          ELSE 5
        END,
        a.seq DESC,
        a.id DESC
    ) AS rn
  FROM episode_assets ea
  INNER JOIN assets a ON a.id = ea.asset_id
)
UPDATE episode_assets
SET sort_order = (
  SELECT ordered.rn
  FROM ordered
  WHERE ordered.episode_id = episode_assets.episode_id
    AND ordered.asset_id = episode_assets.asset_id
);

CREATE INDEX IF NOT EXISTS idx_episode_assets_sort ON episode_assets (episode_id, sort_order);
