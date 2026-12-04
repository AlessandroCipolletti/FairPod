<?php

declare(strict_types=1);

const ASSET_KINDS = ['take', 'performance', 'music', 'sfx', 'master', 'cover', 'video'];
const EQ_PRESETS = ['flat', 'voice', 'lowcut', 'podcast'];

function assetOut(array $row): array
{
    $transcript = isset($row['transcript_text']) && is_string($row['transcript_text']) ? $row['transcript_text'] : null;
    if ($transcript !== null && trim($transcript) === '') {
        $transcript = null;
    }
    return [
        'id' => (int) $row['id'],
        'episodeId' => $row['episode_id'] !== null ? (int) $row['episode_id'] : null,
        'kind' => $row['kind'],
        'seq' => (int) $row['seq'],
        'label' => $row['label'],
        'mime' => $row['mime'],
        'durationMs' => $row['duration_ms'] !== null ? (int) $row['duration_ms'] : null,
        'source' => $row['source'],
        'prompt' => $row['prompt'],
        'transcriptText' => $transcript,
        'isFavorite' => (int) ($row['is_favorite'] ?? 0) === 1,
        'createdAt' => $row['created_at'],
    ];
}

function isShareableKind(string $kind): bool
{
    return $kind === 'music' || $kind === 'sfx';
}

function nextSortOrder(int $episodeId): int
{
    $stmt = db()->prepare('SELECT COALESCE(MIN(sort_order), 1) FROM episode_assets WHERE episode_id = ?');
    $stmt->execute([$episodeId]);
    return (int) $stmt->fetchColumn() - 1;
}

function linkAssetToEpisode(int $episodeId, int $assetId): void
{
    $exists = db()->prepare('SELECT 1 FROM episode_assets WHERE episode_id = ? AND asset_id = ?');
    $exists->execute([$episodeId, $assetId]);
    if ($exists->fetchColumn()) {
        return;
    }
    db()->prepare(
        'INSERT INTO episode_assets (episode_id, asset_id, sort_order) VALUES (?, ?, ?)'
    )->execute([$episodeId, $assetId, nextSortOrder($episodeId)]);
}

function unlinkAssetFromEpisode(int $episodeId, int $assetId): void
{
    db()->prepare('DELETE FROM episode_assets WHERE episode_id = ? AND asset_id = ?')->execute([$episodeId, $assetId]);
}

function assetLinkCount(int $assetId): int
{
    $stmt = db()->prepare('SELECT COUNT(*) FROM episode_assets WHERE asset_id = ?');
    $stmt->execute([$assetId]);
    return (int) $stmt->fetchColumn();
}

function loadAssetRow(int $assetId): array
{
    $stmt = db()->prepare('SELECT * FROM assets WHERE id = ?');
    $stmt->execute([$assetId]);
    $row = $stmt->fetch();
    if (!$row) {
        fail('Audio not found', 404);
    }
    return $row;
}

function purgeAssetIfOrphan(array $asset): bool
{
    $assetId = (int) $asset['id'];
    if (assetLinkCount($assetId) > 0) {
        return false;
    }
    if ((int) ($asset['is_favorite'] ?? 0) === 1) {
        return false;
    }
    deleteStored($asset['file_path']);
    db()->prepare('DELETE FROM assets WHERE id = ?')->execute([$assetId]);
    return true;
}

function episodeOut(array $row, array $assets): array
{
    $timeline = json_decode((string) $row['timeline_json'], true);
    $eq = json_decode((string) $row['eq_json'], true);
    $masterTimeline = $row['master_timeline_json'];
    $masterEq = $row['master_eq_json'];
    $stale = false;
    if (!empty($row['final_audio_path'])) {
        $stale = $masterTimeline !== $row['timeline_json'] || $masterEq !== $row['eq_json'];
    }
    return [
        'id' => (int) $row['id'],
        'title' => $row['title'],
        'status' => $row['status'],
        'scriptText' => $row['script_text'],
        'hasCover' => !empty($row['cover_image_path']),
        'timeline' => is_array($timeline) ? $timeline : [],
        'eq' => is_array($eq) ? $eq : ['preset' => 'flat'],
        'hasMaster' => !empty($row['final_audio_path']),
        'masterStale' => $stale,
        'youtubeVideoId' => $row['youtube_video_id'],
        'youtubeUrl' => $row['youtube_url'],
        'createdAt' => $row['created_at'],
        'updatedAt' => $row['updated_at'],
        'assets' => array_map('assetOut', $assets),
    ];
}

function loadEpisodeRow(int $id): array
{
    $stmt = db()->prepare('SELECT * FROM episodes WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) {
        fail('Episode not found', 404);
    }
    return $row;
}

function loadAssets(int $episodeId): array
{
    $stmt = db()->prepare(
        'SELECT a.* FROM assets a
         INNER JOIN episode_assets ea ON ea.asset_id = a.id
         WHERE ea.episode_id = ?
         ORDER BY ea.sort_order ASC, a.id ASC'
    );
    $stmt->execute([$episodeId]);
    return $stmt->fetchAll();
}

function listFavoriteAssets(): array
{
    $stmt = db()->query(
        "SELECT * FROM assets
         WHERE is_favorite = 1 AND kind IN ('music', 'sfx')
         ORDER BY kind, id DESC"
    );
    return array_map('assetOut', $stmt->fetchAll());
}

function presentEpisode(int $id): array
{
    return episodeOut(loadEpisodeRow($id), loadAssets($id));
}

function touchEpisode(int $id, array $fields): void
{
    $fields['updated_at'] = nowIso();
    $sets = [];
    $values = [];
    foreach ($fields as $column => $value) {
        $sets[] = $column . ' = ?';
        $values[] = $value;
    }
    $values[] = $id;
    $sql = 'UPDATE episodes SET ' . implode(', ', $sets) . ' WHERE id = ?';
    db()->prepare($sql)->execute($values);
}

function assertDraft(array $row): void
{
    if ($row['status'] !== 'draft') {
        fail('This episode is locked. Move it back to draft to edit.', 409);
    }
}

function assertNotPublished(array $row): void
{
    if ($row['status'] === 'published') {
        fail('Published episodes cannot be changed', 409);
    }
}

function listEpisodes(): array
{
    $rows = db()->query('SELECT * FROM episodes ORDER BY updated_at DESC, id DESC')->fetchAll();
    $out = [];
    foreach ($rows as $row) {
        $summary = episodeOut($row, []);
        $summary['scriptText'] = '';
        $summary['timeline'] = [];
        $out[] = $summary;
    }
    return $out;
}

function defaultEpisodeTitle(int $id): string
{
    return $id . ' - ';
}

function createEpisode(): array
{
    $now = nowIso();
    $stmt = db()->prepare(
        'INSERT INTO episodes (title, status, script_text, timeline_json, eq_json, created_at, updated_at)
         VALUES (NULL, \'draft\', \'\', \'[]\', \'{"preset":"flat"}\', ?, ?)'
    );
    $stmt->execute([$now, $now]);
    $id = (int) db()->lastInsertId();
    db()->prepare('UPDATE episodes SET title = ? WHERE id = ?')->execute([defaultEpisodeTitle($id), $id]);
    return presentEpisode($id);
}

function updateEpisode(int $id, array $body): array
{
    $row = loadEpisodeRow($id);
    $fields = [];
    if (array_key_exists('title', $body)) {
        assertNotPublished($row);
        $title = (string) $body['title'];
        $fields['title'] = trim($title) === '' ? defaultEpisodeTitle($id) : $title;
    }
    if (array_key_exists('scriptText', $body) || array_key_exists('timeline', $body) || array_key_exists('eq', $body)) {
        assertDraft($row);
    }
    if (array_key_exists('scriptText', $body)) {
        $fields['script_text'] = (string) $body['scriptText'];
    }
    if (array_key_exists('timeline', $body)) {
        if (!is_array($body['timeline'])) {
            fail('Timeline must be a list', 400);
        }
        $fields['timeline_json'] = json_encode(normalizeTimeline($body['timeline']), JSON_UNESCAPED_UNICODE);
    }
    if (array_key_exists('eq', $body)) {
        $preset = is_array($body['eq']) ? (string) ($body['eq']['preset'] ?? 'flat') : 'flat';
        if (!in_array($preset, EQ_PRESETS, true)) {
            $preset = 'flat';
        }
        $fields['eq_json'] = json_encode(['preset' => $preset], JSON_UNESCAPED_UNICODE);
    }
    if ($fields !== []) {
        touchEpisode($id, $fields);
    }
    return presentEpisode($id);
}

function normalizeTimeline(array $clips): array
{
    $clean = [];
    foreach ($clips as $clip) {
        if (!is_array($clip) || !isset($clip['assetId'])) {
            continue;
        }
        $clean[] = [
            'id' => isset($clip['id']) && is_string($clip['id']) && $clip['id'] !== '' ? $clip['id'] : bin2hex(random_bytes(6)),
            'assetId' => (int) $clip['assetId'],
            'inMs' => max(0, (int) ($clip['inMs'] ?? 0)),
            'outMs' => max(0, (int) ($clip['outMs'] ?? 0)),
            'gain' => max(0, min(2, (float) ($clip['gain'] ?? 1))),
        ];
    }
    return $clean;
}

function wipeDatabase(): void
{
    $pdo = db();
    $pdo->exec('DELETE FROM episode_assets');
    $pdo->exec('DELETE FROM assets');
    $pdo->exec('DELETE FROM episodes');
    $sequence = $pdo->query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'")->fetchColumn();
    if ($sequence) {
        $pdo->exec("DELETE FROM sqlite_sequence WHERE name IN ('assets', 'episodes')");
    }
    $pdo->exec('VACUUM');
    clearDirectory(mediaRoot());
}

function clearDirectory(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    $items = scandir($dir);
    if ($items === false) {
        return;
    }
    foreach ($items as $item) {
        if ($item === '.' || $item === '..') {
            continue;
        }
        $path = $dir . '/' . $item;
        if (is_dir($path)) {
            clearDirectory($path);
            rmdir($path);
        } elseif (is_file($path)) {
            unlink($path);
        }
    }
}

function deleteEpisode(int $id): void
{
    $row = loadEpisodeRow($id);
    $assets = loadAssets($id);
    db()->prepare('DELETE FROM episodes WHERE id = ?')->execute([$id]);
    db()->prepare('UPDATE assets SET episode_id = NULL WHERE episode_id = ?')->execute([$id]);
    foreach ($assets as $asset) {
        if (isShareableKind((string) $asset['kind'])) {
            purgeAssetIfOrphan($asset);
            continue;
        }
        deleteStored($asset['file_path']);
        db()->prepare('DELETE FROM assets WHERE id = ?')->execute([(int) $asset['id']]);
    }
    deleteStored($row['cover_image_path']);
    deleteStored($row['final_audio_path']);
    deleteStored($row['final_video_path']);
    $dir = mediaRoot() . '/' . $id;
    if (is_dir($dir)) {
        @rmdir($dir);
    }
}

function nextSeq(int $episodeId, string $kind): int
{
    $stmt = db()->prepare('SELECT COALESCE(MAX(seq), 0) + 1 FROM assets WHERE episode_id = ? AND kind = ?');
    $stmt->execute([$episodeId, $kind]);
    return (int) $stmt->fetchColumn();
}

function insertAsset(int $episodeId, string $kind, string $relative, string $mime, ?int $durationMs, string $source, ?string $prompt, ?string $label = null): array
{
    $seq = nextSeq($episodeId, $kind);
    $labels = [
        'take' => 'Take',
        'performance' => 'Production take',
        'music' => 'Music',
        'sfx' => 'Sound effect',
        'master' => 'Master',
        'cover' => 'Cover',
        'video' => 'Video',
    ];
    $label = $label ?? (($labels[$kind] ?? 'Audio') . ' ' . $seq);
    $stmt = db()->prepare(
        'INSERT INTO assets (episode_id, kind, seq, label, file_path, mime, duration_ms, source, prompt, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $stmt->execute([$episodeId, $kind, $seq, $label, $relative, $mime, $durationMs, $source, $prompt, nowIso()]);
    $id = (int) db()->lastInsertId();
    linkAssetToEpisode($episodeId, $id);
    $found = db()->prepare('SELECT * FROM assets WHERE id = ?');
    $found->execute([$id]);
    $row = $found->fetch();
    return assetOut($row);
}

function loadAsset(int $episodeId, int $assetId): array
{
    $stmt = db()->prepare(
        'SELECT a.* FROM assets a
         INNER JOIN episode_assets ea ON ea.asset_id = a.id
         WHERE ea.episode_id = ? AND a.id = ?'
    );
    $stmt->execute([$episodeId, $assetId]);
    $row = $stmt->fetch();
    if (!$row) {
        fail('Audio not found', 404);
    }
    return $row;
}

function addUploadedAsset(int $episodeId, string $kind): array
{
    if (!in_array($kind, ['take', 'performance', 'cover'], true)) {
        fail('Unsupported upload', 400);
    }
    $row = loadEpisodeRow($episodeId);
    if ($kind === 'cover') {
        assertNotPublished($row);
    } else {
        assertDraft($row);
    }
    if (!isset($_FILES['file'])) {
        fail('Missing file', 400);
    }
    $stored = storeUploadedFile($episodeId, $kind, $_FILES['file'], $kind === 'cover' ? 'jpg' : 'webm');
    $duration = isset($_POST['durationMs']) && $_POST['durationMs'] !== '' ? (int) $_POST['durationMs'] : null;
    if ($kind === 'cover') {
        replaceCover($episodeId, $stored['relative'], $stored['mime']);
        touchEpisode($episodeId, []);
        return presentEpisode($episodeId);
    }
    insertAsset($episodeId, $kind, $stored['relative'], $stored['mime'], $duration, 'record', null);
    touchEpisode($episodeId, []);
    return presentEpisode($episodeId);
}

function replaceCover(int $episodeId, string $relative, string $mime): void
{
    $existing = db()->prepare('SELECT * FROM assets WHERE episode_id = ? AND kind = \'cover\'');
    $existing->execute([$episodeId]);
    foreach ($existing->fetchAll() as $asset) {
        if ($asset['file_path'] !== $relative) {
            deleteStored($asset['file_path']);
        }
        db()->prepare('DELETE FROM assets WHERE id = ?')->execute([(int) $asset['id']]);
    }
    $row = loadEpisodeRow($episodeId);
    if (!empty($row['cover_image_path']) && $row['cover_image_path'] !== $relative) {
        deleteStored($row['cover_image_path']);
    }
    insertAsset($episodeId, 'cover', $relative, $mime, null, 'upload', null, 'Cover');
    touchEpisode($episodeId, ['cover_image_path' => $relative]);
}

function updateAssetDuration(int $episodeId, int $assetId, int $durationMs): array
{
    $row = loadEpisodeRow($episodeId);
    assertDraft($row);
    loadAsset($episodeId, $assetId);
    db()->prepare('UPDATE assets SET duration_ms = ? WHERE id = ?')->execute([max(0, $durationMs), $assetId]);
    touchEpisode($episodeId, []);
    return presentEpisode($episodeId);
}

function assetLinkedToEpisode(int $episodeId, int $assetId): bool
{
    $stmt = db()->prepare('SELECT 1 FROM episode_assets WHERE episode_id = ? AND asset_id = ?');
    $stmt->execute([$episodeId, $assetId]);
    return (bool) $stmt->fetchColumn();
}

function renameAsset(int $episodeId, int $assetId, string $label): array
{
    $episode = loadEpisodeRow($episodeId);
    assertNotPublished($episode);
    $label = trim($label);
    if ($label === '') {
        fail('Give this audio a name', 400);
    }
    $asset = loadAssetRow($assetId);
    $linked = assetLinkedToEpisode($episodeId, $assetId);
    if (!$linked) {
        if (!isShareableKind((string) $asset['kind']) || (int) ($asset['is_favorite'] ?? 0) !== 1) {
            fail('Audio not found', 404);
        }
    }
    if (!in_array((string) $asset['kind'], ['take', 'performance', 'music', 'sfx'], true)) {
        fail('This file cannot be renamed', 400);
    }
    db()->prepare('UPDATE assets SET label = ? WHERE id = ?')->execute([$label, $assetId]);
    touchEpisode($episodeId, []);
    return presentEpisode($episodeId);
}

function reorderEpisodeAssets(int $episodeId, array $assetIds): array
{
    $episode = loadEpisodeRow($episodeId);
    assertDraft($episode);
    $ids = [];
    foreach ($assetIds as $assetId) {
        $id = (int) $assetId;
        if ($id > 0) {
            $ids[] = $id;
        }
    }
    $ids = array_values(array_unique($ids));
    if ($ids === []) {
        fail('Nothing to reorder', 400);
    }
    $current = loadAssets($episodeId);
    $currentIds = array_map(static fn(array $row): int => (int) $row['id'], $current);
    $currentSet = array_fill_keys($currentIds, true);
    foreach ($ids as $id) {
        if (!isset($currentSet[$id])) {
            fail('Audio not found on this episode', 404);
        }
    }
    $idSet = array_fill_keys($ids, true);
    $reorderedGroup = $ids;
    $groupIndex = 0;
    $nextOrder = [];
    foreach ($currentIds as $id) {
        if (isset($idSet[$id])) {
            $nextOrder[] = $reorderedGroup[$groupIndex++];
        } else {
            $nextOrder[] = $id;
        }
    }
    $stmt = db()->prepare('UPDATE episode_assets SET sort_order = ? WHERE episode_id = ? AND asset_id = ?');
    foreach ($nextOrder as $index => $assetId) {
        $stmt->execute([$index + 1, $episodeId, $assetId]);
    }
    touchEpisode($episodeId, []);
    return presentEpisode($episodeId);
}

function removeAssetFromTimeline(array $episode, int $assetId): array
{
    $timeline = json_decode((string) $episode['timeline_json'], true);
    if (!is_array($timeline)) {
        $timeline = [];
    }
    return array_values(array_filter($timeline, static function ($clip) use ($assetId) {
        return is_array($clip) && (int) ($clip['assetId'] ?? 0) !== $assetId;
    }));
}

function deleteAsset(int $episodeId, int $assetId): array
{
    $episode = loadEpisodeRow($episodeId);
    assertDraft($episode);
    $asset = loadAsset($episodeId, $assetId);
    if ($asset['kind'] === 'master') {
        unlinkAssetFromEpisode($episodeId, $assetId);
        deleteStored($asset['file_path']);
        db()->prepare('DELETE FROM assets WHERE id = ?')->execute([$assetId]);
        touchEpisode($episodeId, [
            'final_audio_path' => null,
            'master_timeline_json' => null,
            'master_eq_json' => null,
        ]);
        return presentEpisode($episodeId);
    }
    $timeline = removeAssetFromTimeline($episode, $assetId);
    if (isShareableKind((string) $asset['kind'])) {
        unlinkAssetFromEpisode($episodeId, $assetId);
        purgeAssetIfOrphan($asset);
        touchEpisode($episodeId, [
            'timeline_json' => json_encode(normalizeTimeline($timeline), JSON_UNESCAPED_UNICODE),
        ]);
        return presentEpisode($episodeId);
    }
    unlinkAssetFromEpisode($episodeId, $assetId);
    deleteStored($asset['file_path']);
    db()->prepare('DELETE FROM assets WHERE id = ?')->execute([$assetId]);
    if ($asset['kind'] === 'cover') {
        touchEpisode($episodeId, [
            'cover_image_path' => null,
            'timeline_json' => json_encode(normalizeTimeline($timeline), JSON_UNESCAPED_UNICODE),
        ]);
    } else {
        touchEpisode($episodeId, [
            'timeline_json' => json_encode(normalizeTimeline($timeline), JSON_UNESCAPED_UNICODE),
        ]);
    }
    return presentEpisode($episodeId);
}

function attachFavoriteToEpisode(int $episodeId, int $assetId): array
{
    $episode = loadEpisodeRow($episodeId);
    assertDraft($episode);
    $asset = loadAssetRow($assetId);
    if (!isShareableKind((string) $asset['kind'])) {
        fail('Only music and sound effects can be attached from favorites', 400);
    }
    if ((int) ($asset['is_favorite'] ?? 0) !== 1) {
        fail('Only favorites can be added from the library', 400);
    }
    linkAssetToEpisode($episodeId, $assetId);
    touchEpisode($episodeId, []);
    return presentEpisode($episodeId);
}

function detachFavoriteFromEpisode(int $episodeId, int $assetId): array
{
    $episode = loadEpisodeRow($episodeId);
    assertDraft($episode);
    $asset = loadAsset($episodeId, $assetId);
    if (!isShareableKind((string) $asset['kind'])) {
        fail('Only music and sound effects can be detached this way', 400);
    }
    $timeline = removeAssetFromTimeline($episode, $assetId);
    unlinkAssetFromEpisode($episodeId, $assetId);
    purgeAssetIfOrphan($asset);
    touchEpisode($episodeId, [
        'timeline_json' => json_encode(normalizeTimeline($timeline), JSON_UNESCAPED_UNICODE),
    ]);
    return presentEpisode($episodeId);
}

function setAssetFavorite(int $assetId, bool $favorite): array
{
    $asset = loadAssetRow($assetId);
    if (!isShareableKind((string) $asset['kind'])) {
        fail('Only music and sound effects can be favorites', 400);
    }
    db()->prepare('UPDATE assets SET is_favorite = ? WHERE id = ?')->execute([$favorite ? 1 : 0, $assetId]);
    $asset['is_favorite'] = $favorite ? 1 : 0;
    if (!$favorite) {
        if (purgeAssetIfOrphan($asset)) {
            return ['asset' => null, 'purged' => true, 'favorites' => listFavoriteAssets()];
        }
    }
    return ['asset' => assetOut(loadAssetRow($assetId)), 'purged' => false, 'favorites' => listFavoriteAssets()];
}

function appendTranscript(string $script, string $text): string
{
    if ($text === '') {
        return $script;
    }
    if (trim($script) === '') {
        return $text;
    }
    return rtrim($script) . "\n\n\n" . $text;
}

function saveAssetTranscript(int $assetId, string $text): void
{
    db()->prepare('UPDATE assets SET transcript_text = ? WHERE id = ?')->execute([$text, $assetId]);
}

function promoteTakeToPerformance(int $episodeId, int $assetId): array
{
    $episode = loadEpisodeRow($episodeId);
    assertDraft($episode);
    $asset = loadAsset($episodeId, $assetId);
    if ($asset['kind'] !== 'take') {
        fail('Only script takes can be promoted to production', 400);
    }
    $source = absoluteStored((string) $asset['file_path']);
    if (!is_file($source)) {
        fail('Audio file missing', 404);
    }
    $ext = pathinfo($source, PATHINFO_EXTENSION);
    if (!is_string($ext) || $ext === '') {
        $ext = 'webm';
    }
    $dir = mediaRoot() . '/' . $episodeId;
    ensureDir($dir);
    $dest = $dir . '/performance-' . bin2hex(random_bytes(6)) . '.' . $ext;
    if (!copy($source, $dest)) {
        fail('Could not promote that take', 500);
    }
    $created = insertAsset(
        $episodeId,
        'performance',
        relativeToRoot($dest),
        (string) $asset['mime'],
        $asset['duration_ms'] !== null ? (int) $asset['duration_ms'] : null,
        'promote',
        null,
    );
    $transcript = isset($asset['transcript_text']) && is_string($asset['transcript_text']) ? trim($asset['transcript_text']) : '';
    if ($transcript !== '') {
        saveAssetTranscript((int) $created['id'], $transcript);
    }
    touchEpisode($episodeId, []);
    return presentEpisode($episodeId);
}

function transcribeAsset(int $episodeId, int $assetId): array
{
    $episode = loadEpisodeRow($episodeId);
    assertDraft($episode);
    $asset = loadAsset($episodeId, $assetId);
    if (!in_array($asset['kind'], ['take', 'performance'], true)) {
        fail('Only recordings can be transcribed into the script', 400);
    }
    $stored = isset($asset['transcript_text']) && is_string($asset['transcript_text']) ? trim($asset['transcript_text']) : '';
    if ($stored !== '') {
        $text = $stored;
    } else {
        $text = transcribeFile(absoluteStored($asset['file_path']), (string) $asset['mime']);
        if ($text === '') {
            fail('Transcription was empty', 502);
        }
        saveAssetTranscript($assetId, $text);
    }
    $fresh = loadEpisodeRow($episodeId);
    $script = appendTranscript((string) $fresh['script_text'], $text);
    touchEpisode($episodeId, ['script_text' => $script]);
    return presentEpisode($episodeId);
}

function transcribeLooseUpload(): array
{
    if (!isset($_FILES['file'])) {
        fail('Missing file', 400);
    }
    $tmp = (string) ($_FILES['file']['tmp_name'] ?? '');
    if ($tmp === '' || !is_uploaded_file($tmp)) {
        fail('Upload failed', 400);
    }
    $mime = detectMime($tmp, (string) ($_FILES['file']['type'] ?? 'audio/webm'));
    $text = transcribeFile($tmp, $mime);
    return ['text' => $text];
}

function createGeneratedAsset(int $episodeId, string $kind, string $bytes, string $prompt): array
{
    $row = loadEpisodeRow($episodeId);
    assertDraft($row);
    $stored = storeBytes($episodeId, $kind, $bytes, 'audio/mpeg', 'mp3');
    $source = $kind === 'music' ? 'eleven_music' : 'eleven_sfx';
    insertAsset($episodeId, $kind, $stored['relative'], 'audio/mpeg', null, $source, $prompt);
    touchEpisode($episodeId, []);
    return presentEpisode($episodeId);
}

function saveMaster(int $episodeId): array
{
    $row = loadEpisodeRow($episodeId);
    assertDraft($row);
    if (!isset($_FILES['file'])) {
        fail('Missing master file', 400);
    }
    $timeline = json_decode((string) $row['timeline_json'], true);
    if (!is_array($timeline) || $timeline === []) {
        fail('Add clips to the timeline before exporting a master', 400);
    }
    $stored = storeUploadedFile($episodeId, 'master', $_FILES['file'], 'wav');
    $duration = isset($_POST['durationMs']) && $_POST['durationMs'] !== '' ? (int) $_POST['durationMs'] : null;
    $existing = db()->prepare('SELECT * FROM assets WHERE episode_id = ? AND kind = \'master\'');
    $existing->execute([$episodeId]);
    foreach ($existing->fetchAll() as $asset) {
        deleteStored($asset['file_path']);
        db()->prepare('DELETE FROM assets WHERE id = ?')->execute([(int) $asset['id']]);
    }
    if (!empty($row['final_audio_path'])) {
        deleteStored($row['final_audio_path']);
    }
    insertAsset($episodeId, 'master', $stored['relative'], $stored['mime'], $duration, 'timeline_render', null, 'Master');
    touchEpisode($episodeId, [
        'final_audio_path' => $stored['relative'],
        'master_timeline_json' => $row['timeline_json'],
        'master_eq_json' => $row['eq_json'],
    ]);
    return presentEpisode($episodeId);
}

function copyPreviousCover(int $episodeId): void
{
    $row = loadEpisodeRow($episodeId);
    if (!empty($row['cover_image_path'])) {
        return;
    }
    $stmt = db()->prepare(
        'SELECT cover_image_path FROM episodes
         WHERE id != ? AND cover_image_path IS NOT NULL AND cover_image_path != \'\'
           AND status IN (\'ready\', \'published\')
         ORDER BY updated_at DESC LIMIT 1'
    );
    $stmt->execute([$episodeId]);
    $previous = $stmt->fetchColumn();
    if (!is_string($previous) || $previous === '') {
        return;
    }
    $source = absoluteStored($previous);
    if (!is_file($source)) {
        return;
    }
    $ext = pathinfo($source, PATHINFO_EXTENSION) ?: 'jpg';
    $dir = mediaRoot() . '/' . $episodeId;
    ensureDir($dir);
    $dest = $dir . '/cover-' . bin2hex(random_bytes(6)) . '.' . $ext;
    if (!copy($source, $dest)) {
        return;
    }
    $mime = detectMime($dest, 'image/jpeg');
    replaceCover($episodeId, relativeToRoot($dest), $mime);
}

function markReady(int $episodeId): array
{
    $row = loadEpisodeRow($episodeId);
    if ($row['status'] === 'published') {
        fail('This episode is already published', 409);
    }
    if (empty($row['final_audio_path'])) {
        fail('Export a master from the timeline first', 400);
    }
    if ($row['status'] === 'draft') {
        if ($row['master_timeline_json'] !== $row['timeline_json'] || $row['master_eq_json'] !== $row['eq_json']) {
            fail('The timeline changed after the last master export. Export again.', 400);
        }
        touchEpisode($episodeId, ['status' => 'ready']);
        copyPreviousCover($episodeId);
    }
    return presentEpisode($episodeId);
}

function reopenEpisode(int $episodeId): array
{
    $row = loadEpisodeRow($episodeId);
    if ($row['status'] === 'published') {
        fail('Published episodes stay read-only', 409);
    }
    if ($row['status'] !== 'draft') {
        touchEpisode($episodeId, ['status' => 'draft']);
    }
    return presentEpisode($episodeId);
}

function publishEpisode(int $episodeId): array
{
    set_time_limit(0);
    $row = loadEpisodeRow($episodeId);
    if ($row['status'] === 'published') {
        fail('This episode is already published', 409);
    }
    if ($row['status'] !== 'ready') {
        fail('Mark the episode ready before publishing', 409);
    }
    if (empty($row['final_audio_path']) || !is_file(absoluteStored($row['final_audio_path']))) {
        fail('Export a master before publishing', 400);
    }
    if (!isset($_FILES['file'])) {
        fail('Missing video file', 400);
    }
    $title = trim((string) ($_POST['title'] ?? $row['title'] ?? ''));
    if ($title === '') {
        fail('Add a title before publishing', 400);
    }
    $stored = storeUploadedFile($episodeId, 'video', $_FILES['file'], 'mp4');
    if (!empty($row['final_video_path'])) {
        deleteStored($row['final_video_path']);
    }
    $oldVideos = db()->prepare('SELECT * FROM assets WHERE episode_id = ? AND kind = \'video\'');
    $oldVideos->execute([$episodeId]);
    foreach ($oldVideos->fetchAll() as $asset) {
        deleteStored($asset['file_path']);
        db()->prepare('DELETE FROM assets WHERE id = ?')->execute([(int) $asset['id']]);
    }
    insertAsset($episodeId, 'video', $stored['relative'], $stored['mime'], null, 'timeline_render', null, 'Video');
    touchEpisode($episodeId, [
        'title' => $title,
        'final_video_path' => $stored['relative'],
    ]);
    $description = (string) $row['script_text'];
    if (strlen($description) > 4900) {
        $description = substr($description, 0, 4900) . "\n…";
    }
    $thumb = !empty($row['cover_image_path']) ? absoluteStored($row['cover_image_path']) : null;
    $videoMime = $stored['mime'];
    if (!str_starts_with($videoMime, 'video/mp4') && $videoMime !== 'video/mp4') {
        // YouTube accepts webm too; the resumable session was opened as video/mp4.
        // Re-open is unnecessary for webm if we send the real type. Most exports are mp4.
    }
    try {
        $uploaded = uploadYoutubeVideo($stored['absolute'], $title, $description, $thumb);
    } catch (Throwable $error) {
        throw $error;
    }
    touchEpisode($episodeId, [
        'status' => 'published',
        'youtube_video_id' => $uploaded['id'],
        'youtube_url' => $uploaded['url'],
    ]);
    return presentEpisode($episodeId);
}

function serveAsset(int $assetId): never
{
    $stmt = db()->prepare('SELECT * FROM assets WHERE id = ?');
    $stmt->execute([$assetId]);
    $row = $stmt->fetch();
    if (!$row) {
        fail('File not found', 404);
    }
    serveFile(absoluteStored($row['file_path']), (string) ($row['mime'] ?? 'application/octet-stream'));
}

function serveCover(int $episodeId): never
{
    $row = loadEpisodeRow($episodeId);
    if (empty($row['cover_image_path'])) {
        fail('No cover image', 404);
    }
    $path = absoluteStored($row['cover_image_path']);
    serveFile($path, detectMime($path, 'image/jpeg'));
}
