<?php

declare(strict_types=1);

require __DIR__ . '/bootstrap.php';
require __DIR__ . '/lib/http.php';
require __DIR__ . '/lib/db.php';
require __DIR__ . '/lib/auth.php';
require __DIR__ . '/lib/storage.php';
require __DIR__ . '/lib/elevenlabs.php';
require __DIR__ . '/lib/youtube.php';
require __DIR__ . '/lib/episodes.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = requestPath();

if ($method === 'GET' && $path === '/health') {
    jsonResponse(['ok' => true]);
}

if ($method === 'POST' && $path === '/auth/login') {
    $body = jsonBody();
    loginWithPassword((string) ($body['password'] ?? ''));
}

if ($method === 'POST' && $path === '/auth/logout') {
    clearSessionCookie();
    jsonResponse(['ok' => true]);
}

if ($method === 'GET' && $path === '/auth/me') {
    requireAuth();
    jsonResponse(['ok' => true]);
}

requireAuth();
db();

if ($method === 'POST' && $path === '/database/wipe') {
    wipeDatabase();
    jsonResponse(['ok' => true]);
}

if ($method === 'GET' && $path === '/episodes') {
    jsonResponse(['episodes' => listEpisodes()]);
}

if ($method === 'POST' && $path === '/episodes') {
    jsonResponse(createEpisode(), 201);
}

if (preg_match('#^/episodes/(\d+)$#', $path, $match)) {
    $id = (int) $match[1];
    if ($method === 'GET') {
        jsonResponse(presentEpisode($id));
    }
    if ($method === 'PATCH') {
        jsonResponse(updateEpisode($id, jsonBody()));
    }
    if ($method === 'DELETE') {
        deleteEpisode($id);
        jsonResponse(['ok' => true]);
    }
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/assets$#', $path, $match)) {
    $kind = (string) ($_POST['kind'] ?? '');
    jsonResponse(addUploadedAsset((int) $match[1], $kind));
}

if ($method === 'PATCH' && preg_match('#^/episodes/(\d+)/assets/(\d+)$#', $path, $match)) {
    $body = jsonBody();
    if (array_key_exists('label', $body)) {
        jsonResponse(renameAsset((int) $match[1], (int) $match[2], (string) $body['label']));
    }
    jsonResponse(updateAssetDuration((int) $match[1], (int) $match[2], (int) ($body['durationMs'] ?? 0)));
}

if ($method === 'PUT' && preg_match('#^/episodes/(\d+)/assets/order$#', $path, $match)) {
    $body = jsonBody();
    $assetIds = is_array($body['assetIds'] ?? null) ? $body['assetIds'] : [];
    jsonResponse(reorderEpisodeAssets((int) $match[1], $assetIds));
}

if ($method === 'DELETE' && preg_match('#^/episodes/(\d+)/assets/(\d+)$#', $path, $match)) {
    jsonResponse(deleteAsset((int) $match[1], (int) $match[2]));
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/assets/(\d+)/promote$#', $path, $match)) {
    jsonResponse(promoteTakeToPerformance((int) $match[1], (int) $match[2]));
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/assets/(\d+)/attach$#', $path, $match)) {
    jsonResponse(attachFavoriteToEpisode((int) $match[1], (int) $match[2]));
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/assets/(\d+)/detach$#', $path, $match)) {
    jsonResponse(detachFavoriteFromEpisode((int) $match[1], (int) $match[2]));
}

if ($method === 'GET' && $path === '/favorites') {
    jsonResponse(['favorites' => listFavoriteAssets()]);
}

if ($method === 'PATCH' && preg_match('#^/assets/(\d+)/favorite$#', $path, $match)) {
    $body = jsonBody();
    jsonResponse(setAssetFavorite((int) $match[1], (bool) ($body['favorite'] ?? false)));
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/transcribe$#', $path, $match)) {
    $body = jsonBody();
    jsonResponse(transcribeAsset((int) $match[1], (int) ($body['assetId'] ?? 0)));
}

if ($method === 'POST' && $path === '/transcribe') {
    jsonResponse(transcribeLooseUpload());
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/generate-music$#', $path, $match)) {
    $body = jsonBody();
    $prompt = trim((string) ($body['prompt'] ?? ''));
    if ($prompt === '') {
        fail('Write a prompt first', 400);
    }
    $bytes = generateMusic($prompt, (int) ($body['musicLengthMs'] ?? 30000), (bool) ($body['forceInstrumental'] ?? true));
    jsonResponse(createGeneratedAsset((int) $match[1], 'music', $bytes, $prompt));
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/generate-sfx$#', $path, $match)) {
    $body = jsonBody();
    $prompt = trim((string) ($body['prompt'] ?? ''));
    if ($prompt === '') {
        fail('Write a prompt first', 400);
    }
    $duration = isset($body['durationSeconds']) && $body['durationSeconds'] !== '' && $body['durationSeconds'] !== null
        ? (float) $body['durationSeconds']
        : null;
    $bytes = generateSfx($prompt, $duration, (bool) ($body['loop'] ?? false), (float) ($body['promptInfluence'] ?? 0.3));
    jsonResponse(createGeneratedAsset((int) $match[1], 'sfx', $bytes, $prompt));
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/master$#', $path, $match)) {
    jsonResponse(saveMaster((int) $match[1]));
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/ready$#', $path, $match)) {
    jsonResponse(markReady((int) $match[1]));
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/reopen$#', $path, $match)) {
    jsonResponse(reopenEpisode((int) $match[1]));
}

if ($method === 'POST' && preg_match('#^/episodes/(\d+)/publish$#', $path, $match)) {
    jsonResponse(publishEpisode((int) $match[1]));
}

if ($method === 'GET' && preg_match('#^/episodes/(\d+)/cover$#', $path, $match)) {
    serveCover((int) $match[1]);
}

if ($method === 'GET' && preg_match('#^/media/(\d+)$#', $path, $match)) {
    serveAsset((int) $match[1]);
}

fail('Not found', 404);
