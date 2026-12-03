<?php

declare(strict_types=1);

$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$docRoot = rtrim($_SERVER['DOCUMENT_ROOT'] ?? dirname(__DIR__), '/');
$apiIndex = $docRoot . '/api/index.php';
if (!is_file($apiIndex)) {
    $apiIndex = dirname(__DIR__) . '/api/index.php';
}

if (str_starts_with($uri, '/api')) {
    require $apiIndex;
    return true;
}

return false;
