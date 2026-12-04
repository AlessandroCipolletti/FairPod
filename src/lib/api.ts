import type { Asset, Episode, EqPreset, Clip } from './types'

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function apiBase(): string {
  const base = import.meta.env.BASE_URL || '/'
  return base.endsWith('/') ? base : `${base}/`
}

export function mediaUrl(assetId: number): string {
  return `${apiBase()}api/media/${assetId}`
}

export function coverUrl(episodeId: number, version: string): string {
  return `${apiBase()}api/episodes/${episodeId}/cover?v=${encodeURIComponent(version)}`
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const response = await fetch(`${apiBase()}api${path}`, {
    ...init,
    headers,
    credentials: 'same-origin',
  })
  const text = await response.text()
  const data = text ? (JSON.parse(text) as { error?: string }) : {}
  if (!response.ok) {
    throw new ApiError(response.status, data.error || response.statusText || 'Request failed')
  }
  return data as T
}

export function login(password: string) {
  return request<{ ok: boolean }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  })
}

export function logout() {
  return request<{ ok: boolean }>('/auth/logout', { method: 'POST' })
}

export function me() {
  return request<{ ok: boolean }>('/auth/me')
}

export function listEpisodes() {
  return request<{ episodes: Episode[] }>('/episodes')
}

export function createEpisode() {
  return request<Episode>('/episodes', { method: 'POST' })
}

export function getEpisode(id: number) {
  return request<Episode>(`/episodes/${id}`)
}

export function patchEpisode(
  id: number,
  body: Partial<{ title: string; scriptText: string; timeline: Clip[]; eq: { preset: EqPreset } }>,
) {
  return request<Episode>(`/episodes/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function deleteEpisode(id: number) {
  return request<{ ok: boolean }>(`/episodes/${id}`, { method: 'DELETE' })
}

export function wipeDatabase() {
  return request<{ ok: boolean }>('/database/wipe', { method: 'POST' })
}

export function uploadAsset(id: number, file: Blob, kind: string, durationMs?: number, filename?: string) {
  const form = new FormData()
  form.set('file', file, filename || 'audio.webm')
  form.set('kind', kind)
  if (durationMs !== undefined) form.set('durationMs', String(Math.round(durationMs)))
  return request<Episode>(`/episodes/${id}/assets`, { method: 'POST', body: form })
}

export function deleteAsset(episodeId: number, assetId: number) {
  return request<Episode>(`/episodes/${episodeId}/assets/${assetId}`, { method: 'DELETE' })
}

export function renameAsset(episodeId: number, assetId: number, label: string) {
  return request<Episode>(`/episodes/${episodeId}/assets/${assetId}`, {
    method: 'PATCH',
    body: JSON.stringify({ label }),
  })
}

export function reorderAssets(episodeId: number, assetIds: number[]) {
  return request<Episode>(`/episodes/${episodeId}/assets/order`, {
    method: 'PUT',
    body: JSON.stringify({ assetIds }),
  })
}

export function promoteTake(episodeId: number, assetId: number) {
  return request<Episode>(`/episodes/${episodeId}/assets/${assetId}/promote`, { method: 'POST' })
}

export function listFavorites() {
  return request<{ favorites: Asset[] }>('/favorites')
}

export function setAssetFavorite(assetId: number, favorite: boolean) {
  return request<{ asset: Asset | null; purged: boolean; favorites: Asset[] }>(`/assets/${assetId}/favorite`, {
    method: 'PATCH',
    body: JSON.stringify({ favorite }),
  })
}

export function attachFavorite(episodeId: number, assetId: number) {
  return request<Episode>(`/episodes/${episodeId}/assets/${assetId}/attach`, { method: 'POST' })
}

export function detachFavorite(episodeId: number, assetId: number) {
  return request<Episode>(`/episodes/${episodeId}/assets/${assetId}/detach`, { method: 'POST' })
}

export function updateDuration(episodeId: number, assetId: number, durationMs: number) {
  return request<Episode>(`/episodes/${episodeId}/assets/${assetId}`, {
    method: 'PATCH',
    body: JSON.stringify({ durationMs }),
  })
}

export function transcribeAsset(episodeId: number, assetId: number) {
  return request<Episode>(`/episodes/${episodeId}/transcribe`, {
    method: 'POST',
    body: JSON.stringify({ assetId }),
  })
}

export function transcribePrompt(file: Blob, filename: string) {
  const form = new FormData()
  form.set('file', file, filename)
  return request<{ text: string }>('/transcribe', { method: 'POST', body: form })
}

export function generateMusic(episodeId: number, prompt: string, musicLengthMs: number, forceInstrumental: boolean) {
  return request<Episode>(`/episodes/${episodeId}/generate-music`, {
    method: 'POST',
    body: JSON.stringify({ prompt, musicLengthMs, forceInstrumental }),
  })
}

export function generateSfx(
  episodeId: number,
  prompt: string,
  durationSeconds: number | null,
  loop: boolean,
  promptInfluence: number,
) {
  return request<Episode>(`/episodes/${episodeId}/generate-sfx`, {
    method: 'POST',
    body: JSON.stringify({ prompt, durationSeconds, loop, promptInfluence }),
  })
}

export function uploadMaster(episodeId: number, file: Blob, durationMs: number) {
  const form = new FormData()
  form.set('file', file, 'master.wav')
  form.set('durationMs', String(Math.round(durationMs)))
  return request<Episode>(`/episodes/${episodeId}/master`, { method: 'POST', body: form })
}

export function markReady(episodeId: number) {
  return request<Episode>(`/episodes/${episodeId}/ready`, { method: 'POST' })
}

export function reopenEpisode(episodeId: number) {
  return request<Episode>(`/episodes/${episodeId}/reopen`, { method: 'POST' })
}

export function publishEpisode(episodeId: number, file: Blob, title: string, filename: string) {
  const form = new FormData()
  form.set('file', file, filename)
  form.set('title', title)
  return request<Episode>(`/episodes/${episodeId}/publish`, { method: 'POST', body: form })
}
