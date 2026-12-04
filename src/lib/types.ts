export type EpisodeStatus = 'draft' | 'ready' | 'published'

export type AssetKind = 'take' | 'performance' | 'music' | 'sfx' | 'master' | 'cover' | 'video'

export type Asset = {
  id: number
  episodeId: number | null
  kind: AssetKind
  seq: number
  label: string | null
  mime: string | null
  durationMs: number | null
  source: string | null
  prompt: string | null
  transcriptText: string | null
  isFavorite: boolean
  createdAt: string
}

export type PendingAsset = {
  id: string
  label: string
  durationMs?: number
}

export type Clip = {
  id: string
  assetId: number
  inMs: number
  outMs: number
  gain: number
}

export type EqPreset = 'flat' | 'voice' | 'lowcut' | 'podcast'

export type Episode = {
  id: number
  title: string | null
  status: EpisodeStatus
  scriptText: string
  hasCover: boolean
  timeline: Clip[]
  eq: { preset: EqPreset }
  hasMaster: boolean
  masterStale: boolean
  youtubeVideoId: string | null
  youtubeUrl: string | null
  createdAt: string
  updatedAt: string
  assets: Asset[]
}

export const EQ_PRESETS: { id: EqPreset; label: string }[] = [
  { id: 'flat', label: 'Flat' },
  { id: 'voice', label: 'Voice boost' },
  { id: 'lowcut', label: 'Low-cut' },
  { id: 'podcast', label: 'Podcast' },
]
