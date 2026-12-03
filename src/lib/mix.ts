import { mediaUrl } from './api'
import type { Asset, Clip, EqPreset } from './types'

const bufferCache = new Map<number, AudioBuffer>()

export function clipLength(clip: Clip, asset?: Asset): number {
  const known = asset?.durationMs ?? 0
  const end = clip.outMs > clip.inMs ? clip.outMs : known
  if (end <= clip.inMs) return known > clip.inMs ? known - clip.inMs : 0
  return end - clip.inMs
}

export function timelineDuration(clips: Clip[], assets: Asset[]): number {
  return clips.reduce((sum, clip) => sum + clipLength(clip, assets.find((asset) => asset.id === clip.assetId)), 0)
}

async function loadBuffer(ctx: BaseAudioContext, assetId: number): Promise<AudioBuffer> {
  const cached = bufferCache.get(assetId)
  if (cached && cached.sampleRate) {
    if (cached.sampleRate === ctx.sampleRate) return cached
  }
  const response = await fetch(mediaUrl(assetId), { credentials: 'same-origin' })
  if (!response.ok) throw new Error('Could not load an audio clip')
  const data = await response.arrayBuffer()
  const decoded = await ctx.decodeAudioData(data.slice(0))
  bufferCache.set(assetId, decoded)
  return decoded
}

export function chainEq(ctx: BaseAudioContext, input: AudioNode, preset: EqPreset): AudioNode {
  let node = input
  const connect = (next: AudioNode) => {
    node.connect(next)
    node = next
  }
  if (preset === 'lowcut' || preset === 'voice' || preset === 'podcast') {
    const highpass = ctx.createBiquadFilter()
    highpass.type = 'highpass'
    highpass.frequency.value = preset === 'lowcut' ? 100 : 80
    highpass.Q.value = 0.707
    connect(highpass)
  }
  if (preset === 'voice' || preset === 'podcast') {
    const presence = ctx.createBiquadFilter()
    presence.type = 'peaking'
    presence.frequency.value = 3000
    presence.Q.value = 1
    presence.gain.value = preset === 'voice' ? 3.5 : 2.2
    connect(presence)
  }
  if (preset === 'podcast') {
    const compressor = ctx.createDynamicsCompressor()
    compressor.threshold.value = -18
    compressor.knee.value = 10
    compressor.ratio.value = 3
    compressor.attack.value = 0.012
    compressor.release.value = 0.22
    connect(compressor)
  }
  return node
}

function schedule(
  ctx: BaseAudioContext,
  destination: AudioNode,
  clips: Clip[],
  assets: Asset[],
  buffers: Map<number, AudioBuffer>,
  baseTime = 0,
) {
  let cursor = 0
  clips.forEach((clip) => {
    const asset = assets.find((item) => item.id === clip.assetId)
    const buffer = buffers.get(clip.assetId)
    const length = clipLength(clip, asset)
    if (!buffer || length <= 0) {
      cursor += length / 1000
      return
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const gain = ctx.createGain()
    gain.gain.value = clip.gain || 1
    source.connect(gain)
    gain.connect(destination)
    const offset = Math.max(0, clip.inMs / 1000)
    const duration = Math.min(length / 1000, Math.max(0, buffer.duration - offset))
    source.start(baseTime + cursor, offset, duration)
    cursor += duration
  })
  return cursor
}

export type TimelinePlayback = {
  stop: () => void
  context: AudioContext
  startAt: number
  duration: number
}

export async function playTimeline(clips: Clip[], assets: Asset[], preset: EqPreset): Promise<TimelinePlayback> {
  const ctx = new AudioContext()
  const input = ctx.createGain()
  const filtered = chainEq(ctx, input, preset)
  filtered.connect(ctx.destination)
  const buffers = new Map<number, AudioBuffer>()
  for (const clip of clips) {
    if (!buffers.has(clip.assetId)) buffers.set(clip.assetId, await loadBuffer(ctx, clip.assetId))
  }
  const startAt = ctx.currentTime + 0.08
  const duration = schedule(ctx, input, clips, assets, buffers, startAt)
  return {
    context: ctx,
    startAt,
    duration,
    stop: () => {
      void ctx.close()
    },
  }
}

export async function renderTimeline(clips: Clip[], assets: Asset[], preset: EqPreset): Promise<AudioBuffer> {
  const sampleRate = 44100
  const totalMs = timelineDuration(clips, assets)
  if (totalMs <= 0) throw new Error('The timeline is empty')
  const length = Math.ceil((totalMs / 1000) * sampleRate) + sampleRate
  const probe = new AudioContext()
  const buffers = new Map<number, AudioBuffer>()
  try {
    for (const clip of clips) {
      if (!buffers.has(clip.assetId)) buffers.set(clip.assetId, await loadBuffer(probe, clip.assetId))
    }
  } finally {
    await probe.close()
  }
  const offline = new OfflineAudioContext(2, length, sampleRate)
  const copied = new Map<number, AudioBuffer>()
  for (const [id, buffer] of buffers) {
    copied.set(id, await copyBuffer(offline, buffer))
  }
  const input = offline.createGain()
  const filtered = chainEq(offline, input, preset)
  filtered.connect(offline.destination)
  schedule(offline, input, clips, assets, copied)
  return offline.startRendering()
}

async function copyBuffer(ctx: BaseAudioContext, buffer: AudioBuffer): Promise<AudioBuffer> {
  let sourceBuffer = buffer
  if (buffer.sampleRate !== ctx.sampleRate) {
    const frames = Math.max(1, Math.ceil(buffer.duration * ctx.sampleRate))
    const offline = new OfflineAudioContext(buffer.numberOfChannels, frames, ctx.sampleRate)
    const source = offline.createBufferSource()
    source.buffer = buffer
    source.connect(offline.destination)
    source.start()
    sourceBuffer = await offline.startRendering()
  }
  const copy = ctx.createBuffer(sourceBuffer.numberOfChannels, sourceBuffer.length, ctx.sampleRate)
  for (let channel = 0; channel < sourceBuffer.numberOfChannels; channel += 1) {
    copy.copyToChannel(sourceBuffer.getChannelData(channel), channel)
  }
  return copy
}

export function encodeWav(buffer: AudioBuffer): Blob {
  const channels = buffer.numberOfChannels
  const sampleRate = buffer.sampleRate
  const samples = buffer.length
  const blockAlign = channels * 2
  const dataSize = samples * blockAlign
  const arrayBuffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(arrayBuffer)
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i))
  }
  write(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true)
  write(36, 'data')
  view.setUint32(40, dataSize, true)
  const data = Array.from({ length: channels }, (_, index) => buffer.getChannelData(index))
  let offset = 44
  for (let i = 0; i < samples; i += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, data[channel][i] ?? 0))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }
  return new Blob([arrayBuffer], { type: 'audio/wav' })
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}
