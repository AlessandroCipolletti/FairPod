<?php

declare(strict_types=1);

function ensureDir(string $dir): void
{
    if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
        throw new RuntimeException('Could not create directory');
    }
}

function extensionForMime(string $mime, string $fallback): string
{
    $map = [
        'audio/webm' => 'webm',
        'audio/mp4' => 'm4a',
        'audio/aac' => 'm4a',
        'audio/mpeg' => 'mp3',
        'audio/wav' => 'wav',
        'audio/x-wav' => 'wav',
        'audio/wave' => 'wav',
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'image/gif' => 'gif',
        'video/mp4' => 'mp4',
        'video/webm' => 'webm',
        'video/quicktime' => 'mov',
    ];
    $base = strtolower(trim(explode(';', $mime)[0]));
    return $map[$base] ?? $fallback;
}

function detectMime(string $path, string $fallback): string
{
    if (class_exists(finfo::class)) {
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $mime = $finfo->file($path);
        if (is_string($mime) && $mime !== '' && $mime !== 'application/octet-stream') {
            return $mime;
        }
    }
    return $fallback !== '' ? $fallback : 'application/octet-stream';
}

function relativeToRoot(string $absolute): string
{
    $root = rtrim(str_replace('\\', '/', projectRoot()), '/') . '/';
    $path = str_replace('\\', '/', $absolute);
    if (!str_starts_with($path, $root)) {
        throw new RuntimeException('Path is outside the project');
    }
    return substr($path, strlen($root));
}

function absoluteStored(string $relative): string
{
    $relative = str_replace('\\', '/', $relative);
    if ($relative === '' || str_contains($relative, '..')) {
        throw new RuntimeException('Invalid stored path');
    }
    return projectRoot() . '/' . ltrim($relative, '/');
}

function storeUploadedFile(int $episodeId, string $prefix, array $file, string $fallbackExt): array
{
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        fail('Upload failed', 400);
    }
    $tmp = (string) ($file['tmp_name'] ?? '');
    if ($tmp === '' || !is_uploaded_file($tmp)) {
        fail('Upload failed', 400);
    }
    $mime = detectMime($tmp, (string) ($file['type'] ?? ''));
    $ext = extensionForMime($mime, $fallbackExt);
    $dir = mediaRoot() . '/' . $episodeId;
    ensureDir($dir);
    $name = $prefix . '-' . bin2hex(random_bytes(6)) . '.' . $ext;
    $dest = $dir . '/' . $name;
    if (!move_uploaded_file($tmp, $dest)) {
        throw new RuntimeException('Could not store upload');
    }
    return [
        'absolute' => $dest,
        'relative' => relativeToRoot($dest),
        'mime' => $mime,
    ];
}

function storeBytes(int $episodeId, string $prefix, string $bytes, string $mime, string $fallbackExt): array
{
    $ext = extensionForMime($mime, $fallbackExt);
    $dir = mediaRoot() . '/' . $episodeId;
    ensureDir($dir);
    $name = $prefix . '-' . bin2hex(random_bytes(6)) . '.' . $ext;
    $dest = $dir . '/' . $name;
    if (file_put_contents($dest, $bytes) === false) {
        throw new RuntimeException('Could not store file');
    }
    return [
        'absolute' => $dest,
        'relative' => relativeToRoot($dest),
        'mime' => $mime,
    ];
}

function deleteStored(?string $relative): void
{
    if ($relative === null || $relative === '') {
        return;
    }
    $path = absoluteStored($relative);
    if (is_file($path)) {
        unlink($path);
    }
}
