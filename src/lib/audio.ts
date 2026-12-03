const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac', 'audio/wav']

export function preferredAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  return MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
}

export function extensionForMime(mime: string): string {
  if (mime.includes('mp4') || mime.includes('aac') || mime.includes('m4a')) return 'm4a'
  if (mime.includes('wav')) return 'wav'
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3'
  return 'webm'
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

export function formatWhen(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** Drop browser "Default …" aliases and scrub hex/USB ids from labels. */
export function cleanMicrophoneLabel(label: string, index = 0): string {
  const cleaned = label
    .replace(/\s*\((?:[0-9a-f]{4}:[0-9a-f]{4}|[0-9a-f]{6,}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || `Microphone ${index + 1}`
}

export async function listMicrophones(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices.filter((device) => {
    if (device.kind !== 'audioinput') return false
    const label = device.label.trim()
    if (label && /^default\b/i.test(label)) return false
    return true
  })
}

/** Capture settings for speech. Browser AGC is off — it often makes the first seconds louder. */
export function podcastAudioConstraints(deviceId = ''): MediaTrackConstraints {
  const audio: MediaTrackConstraints = {
    channelCount: 1,
    autoGainControl: false,
    echoCancellation: false,
    noiseSuppression: false,
  }
  if (deviceId) audio.deviceId = { exact: deviceId }
  return audio
}

export async function openMicrophone(deviceId: string): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: podcastAudioConstraints(deviceId) })
  } catch {
    if (!deviceId) throw new Error('Microphone permission was denied')
    // Fallback if a driver rejects exact deviceId or a constraint.
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          ...podcastAudioConstraints(),
          ...(deviceId ? { deviceId: { ideal: deviceId } } : {}),
        },
      })
    } catch {
      return navigator.mediaDevices.getUserMedia({ audio: true })
    }
  }
}

export function probeDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio()
    audio.preload = 'metadata'
    audio.src = url
    audio.onloadedmetadata = () => {
      resolve(Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : 0)
    }
    audio.onerror = () => resolve(0)
  })
}
