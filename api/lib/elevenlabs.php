<?php

declare(strict_types=1);

function elevenKey(): string
{
    $key = env('ELEVENLABS_API_KEY');
    if ($key === '') {
        fail('ELEVENLABS_API_KEY is not configured', 500);
    }
    return $key;
}

function httpCall(string $method, string $url, array $headers, mixed $body = null, int $timeout = 300): array
{
    $ch = curl_init($url);
    if ($ch === false) {
        throw new RuntimeException('Could not start HTTP request');
    }
    $options = [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER => true,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_HTTPHEADER => $headers,
    ];
    if ($body !== null) {
        $options[CURLOPT_POSTFIELDS] = $body;
    }
    curl_setopt_array($ch, $options);
    $raw = curl_exec($ch);
    if ($raw === false) {
        throw new RuntimeException('HTTP request failed: ' . curl_error($ch));
    }
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $headerSize = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    return [
        'status' => $status,
        'headers' => substr($raw, 0, $headerSize),
        'body' => substr($raw, $headerSize),
    ];
}

function headerValue(string $headers, string $name): ?string
{
    if (preg_match('/^' . preg_quote($name, '/') . ':\s*(.+)$/mi', $headers, $match)) {
        return trim($match[1]);
    }
    return null;
}

function elevenError(array $response, string $fallback): never
{
    $snippet = trim(substr($response['body'], 0, 500));
    $decoded = json_decode($response['body'], true);
    if (is_array($decoded)) {
        $detail = $decoded['detail'] ?? $decoded['message'] ?? $decoded['error'] ?? null;
        if (is_string($detail) && $detail !== '') {
            $snippet = $detail;
        } elseif (is_array($detail) && isset($detail['message']) && is_string($detail['message'])) {
            $snippet = $detail['message'];
        }
    }
    fail($fallback . ($snippet !== '' ? ': ' . $snippet : ''), 502);
}

function transcribeFile(string $path, string $mime): string
{
    $key = elevenKey();
    $response = httpCall(
        'POST',
        'https://api.elevenlabs.io/v1/speech-to-text',
        ['xi-api-key: ' . $key],
        [
            'model_id' => 'scribe_v3',
            'tag_audio_events' => 'false',
            'file' => new CURLFile($path, $mime !== '' ? $mime : 'application/octet-stream', basename($path)),
        ],
    );
    if ($response['status'] < 200 || $response['status'] >= 300) {
        elevenError($response, 'Transcription failed');
    }
    $decoded = json_decode($response['body'], true);
    if (!is_array($decoded) || !isset($decoded['text']) || !is_string($decoded['text'])) {
        fail('Transcription failed: unexpected response', 502);
    }
    return trim($decoded['text']);
}

function generateMusic(string $prompt, int $lengthMs, bool $instrumental): string
{
    $lengthMs = max(3000, min(600000, $lengthMs));
    $payload = [
        'prompt' => $prompt,
        'model_id' => 'music_v2_5',
        'music_length_ms' => $lengthMs,
        'force_instrumental' => $instrumental,
    ];
    $response = httpCall(
        'POST',
        'https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128',
        [
            'xi-api-key: ' . elevenKey(),
            'Content-Type: application/json',
            'Accept: audio/mpeg',
        ],
        json_encode($payload, JSON_UNESCAPED_UNICODE),
    );
    if ($response['status'] < 200 || $response['status'] >= 300) {
        elevenError($response, 'Music generation failed');
    }
    if ($response['body'] === '') {
        fail('Music generation returned an empty file', 502);
    }
    return $response['body'];
}

function generateSfx(string $prompt, ?float $duration, bool $loop, float $influence): string
{
    $payload = [
        'text' => $prompt,
        'model_id' => 'eleven_text_to_sound_v3',
        'loop' => $loop,
        'prompt_influence' => max(0, min(1, $influence)),
    ];
    if ($duration !== null) {
        $payload['duration_seconds'] = max(0.5, min(30, $duration));
    }
    $response = httpCall(
        'POST',
        'https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128',
        [
            'xi-api-key: ' . elevenKey(),
            'Content-Type: application/json',
            'Accept: audio/mpeg',
        ],
        json_encode($payload, JSON_UNESCAPED_UNICODE),
    );
    if ($response['status'] < 200 || $response['status'] >= 300) {
        elevenError($response, 'Sound effect generation failed');
    }
    if ($response['body'] === '') {
        fail('Sound effect generation returned an empty file', 502);
    }
    return $response['body'];
}
