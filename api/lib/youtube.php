<?php

declare(strict_types=1);

function youtubeAccessToken(): string
{
    $clientId = env('YOUTUBE_CLIENT_ID');
    $clientSecret = env('YOUTUBE_CLIENT_SECRET');
    $refresh = env('YOUTUBE_REFRESH_TOKEN');
    if ($clientId === '' || $clientSecret === '' || $refresh === '') {
        fail('YouTube OAuth is not configured. Set YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, and YOUTUBE_REFRESH_TOKEN.', 500);
    }
    $response = httpCall(
        'POST',
        'https://oauth2.googleapis.com/token',
        ['Content-Type: application/x-www-form-urlencoded'],
        http_build_query([
            'client_id' => $clientId,
            'client_secret' => $clientSecret,
            'refresh_token' => $refresh,
            'grant_type' => 'refresh_token',
        ]),
    );
    $decoded = json_decode($response['body'], true);
    if ($response['status'] < 200 || $response['status'] >= 300 || !is_array($decoded) || empty($decoded['access_token'])) {
        $message = is_array($decoded) ? (string) ($decoded['error_description'] ?? $decoded['error'] ?? 'token refresh failed') : 'token refresh failed';
        fail('YouTube authorization failed: ' . $message, 502);
    }
    return (string) $decoded['access_token'];
}

function uploadYoutubeVideo(string $path, string $title, string $description, ?string $thumbnailPath): array
{
    $token = youtubeAccessToken();
    $size = filesize($path);
    if ($size === false) {
        fail('Video file is missing', 500);
    }
    $videoMime = detectMime($path, 'video/mp4');
    if (!str_starts_with($videoMime, 'video/')) {
        $videoMime = 'video/mp4';
    }
    $privacy = env('YOUTUBE_DEFAULT_PRIVACY', 'unlisted');
    if (!in_array($privacy, ['public', 'private', 'unlisted'], true)) {
        $privacy = 'unlisted';
    }
    $meta = [
        'snippet' => [
            'title' => $title !== '' ? $title : 'Untitled episode',
            'description' => $description,
            'categoryId' => env('YOUTUBE_CATEGORY_ID', '22'),
        ],
        'status' => [
            'privacyStatus' => $privacy,
            'selfDeclaredMadeForKids' => false,
        ],
    ];
    $init = httpCall(
        'POST',
        'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
        [
            'Authorization: Bearer ' . $token,
            'Content-Type: application/json; charset=UTF-8',
            'X-Upload-Content-Type: ' . $videoMime,
            'X-Upload-Content-Length: ' . $size,
        ],
        json_encode($meta, JSON_UNESCAPED_UNICODE),
    );
    if ($init['status'] < 200 || $init['status'] >= 300) {
        elevenError($init, 'YouTube upload could not start');
    }
    $location = headerValue($init['headers'], 'Location');
    if ($location === null || $location === '') {
        fail('YouTube did not return an upload URL', 502);
    }
    $handle = fopen($path, 'rb');
    if ($handle === false) {
        fail('Video file is missing', 500);
    }
    $ch = curl_init($location);
    if ($ch === false) {
        fclose($handle);
        throw new RuntimeException('Could not start YouTube upload');
    }
    curl_setopt_array($ch, [
        CURLOPT_PUT => true,
        CURLOPT_INFILE => $handle,
        CURLOPT_INFILESIZE => $size,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 0,
        CURLOPT_HTTPHEADER => [
            'Authorization: Bearer ' . $token,
            'Content-Type: ' . $videoMime,
            'Content-Length: ' . $size,
        ],
    ]);
    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $error = curl_error($ch);
    fclose($handle);
    if ($body === false) {
        throw new RuntimeException('YouTube upload failed: ' . $error);
    }
    $decoded = json_decode($body, true);
    if ($status < 200 || $status >= 300 || !is_array($decoded) || empty($decoded['id'])) {
        $message = is_array($decoded) ? (string) ($decoded['error']['message'] ?? 'upload rejected') : 'upload rejected';
        fail('YouTube upload failed: ' . $message, 502);
    }
    $videoId = (string) $decoded['id'];
    if ($thumbnailPath !== null && is_file($thumbnailPath)) {
        trySetThumbnail($token, $videoId, $thumbnailPath);
    }
    return [
        'id' => $videoId,
        'url' => 'https://www.youtube.com/watch?v=' . rawurlencode($videoId),
    ];
}

function trySetThumbnail(string $token, string $videoId, string $path): void
{
    $mime = detectMime($path, 'image/jpeg');
    $bytes = file_get_contents($path);
    if ($bytes === false) {
        return;
    }
    $response = httpCall(
        'POST',
        'https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=' . rawurlencode($videoId),
        [
            'Authorization: Bearer ' . $token,
            'Content-Type: ' . $mime,
        ],
        $bytes,
    );
    if ($response['status'] < 200 || $response['status'] >= 300) {
        return;
    }
}
