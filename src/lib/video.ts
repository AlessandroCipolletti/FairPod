import { apiBase } from './api'

let ffmpegPromise: Promise<import('@ffmpeg/ffmpeg').FFmpeg> | null = null

function imageName(blob: Blob): string {
  const type = blob.type.toLowerCase()
  if (type.includes('png')) return 'cover.png'
  if (type.includes('webp')) return 'cover.webp'
  if (type.includes('gif')) return 'cover.gif'
  return 'cover.jpg'
}

async function audioDurationSeconds(blob: Blob, fallbackMs?: number): Promise<number> {
  if (fallbackMs && fallbackMs > 0) return fallbackMs / 1000
  const context = new AudioContext()
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer())
    return decoded.duration
  } finally {
    await context.close()
  }
}

async function loadFfmpeg() {
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      const { FFmpeg } = await import('@ffmpeg/ffmpeg')
      const { toBlobURL } = await import('@ffmpeg/util')
      const ffmpeg = new FFmpeg()
      const base = `${apiBase()}ffmpeg`
      await ffmpeg.load({
        coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
      })
      return ffmpeg
    })().catch((error) => {
      ffmpegPromise = null
      throw error
    })
  }
  return ffmpegPromise
}

async function renderWithFfmpeg(imageBlob: Blob, audioBlob: Blob, durationSeconds: number): Promise<Blob> {
  const { fetchFile } = await import('@ffmpeg/util')
  const ffmpeg = await loadFfmpeg()
  const logs: string[] = []
  const onLog = ({ message }: { message: string }) => {
    logs.push(message)
    if (logs.length > 12) logs.shift()
  }
  ffmpeg.on('log', onLog)
  const cover = imageName(imageBlob)
  try {
    await ffmpeg.writeFile(cover, await fetchFile(imageBlob))
    await ffmpeg.writeFile('audio.wav', await fetchFile(audioBlob))
    const code = await ffmpeg.exec([
      '-loop',
      '1',
      '-framerate',
      '2',
      '-i',
      cover,
      '-i',
      'audio.wav',
      '-t',
      durationSeconds.toFixed(3),
      '-vf',
      'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p',
      '-r',
      '2',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-tune',
      'stillimage',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-shortest',
      '-movflags',
      '+faststart',
      'out.mp4',
    ])
    if (code !== 0) {
      throw new Error(logs.join('\n') || 'ffmpeg could not build the video')
    }
    const data = await ffmpeg.readFile('out.mp4')
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    return new Blob([copy], { type: 'video/mp4' })
  } finally {
    ffmpeg.off('log', onLog)
    await ffmpeg.deleteFile(cover).catch(() => undefined)
    await ffmpeg.deleteFile('audio.wav').catch(() => undefined)
    await ffmpeg.deleteFile('out.mp4').catch(() => undefined)
  }
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  width: number,
  height: number,
  sourceWidth: number,
  sourceHeight: number,
) {
  ctx.fillStyle = '#14110e'
  ctx.fillRect(0, 0, width, height)
  const scale = Math.min(width / sourceWidth, height / sourceHeight)
  const w = sourceWidth * scale
  const h = sourceHeight * scale
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
}

async function recordWithMediaRecorder(imageBlob: Blob, audioBlob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(imageBlob)
  const canvas = document.createElement('canvas')
  canvas.width = 1280
  canvas.height = 720
  canvas.style.position = 'fixed'
  canvas.style.left = '-9999px'
  document.body.appendChild(canvas)
  const context = canvas.getContext('2d')
  if (!context) {
    canvas.remove()
    bitmap.close()
    throw new Error('Could not draw the cover')
  }
  drawCover(context, bitmap, canvas.width, canvas.height, bitmap.width, bitmap.height)
  const canvasStream = canvas.captureStream(1)
  const audioContext = new AudioContext()
  try {
    const decoded = await audioContext.decodeAudioData(await audioBlob.arrayBuffer())
    const source = audioContext.createBufferSource()
    source.buffer = decoded
    const destination = audioContext.createMediaStreamDestination()
    source.connect(destination)
    const stream = new MediaStream([...canvasStream.getVideoTracks(), ...destination.stream.getAudioTracks()])
    const candidates = ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm']
    const mime = candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    const chunks: Blob[] = []
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    const stopped = new Promise<Blob>((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }))
    })
    recorder.start(1000)
    source.start()
    const painter = window.setInterval(() => {
      drawCover(context, bitmap, canvas.width, canvas.height, bitmap.width, bitmap.height)
    }, 500)
    await new Promise<void>((resolve) => {
      source.onended = () => resolve()
    })
    window.clearInterval(painter)
    source.disconnect()
    recorder.stop()
    stream.getTracks().forEach((track) => track.stop())
    return await stopped
  } finally {
    await audioContext.close()
    bitmap.close()
    canvas.remove()
  }
}

export async function buildStillVideo(imageBlob: Blob, audioBlob: Blob, durationMs?: number): Promise<Blob> {
  const durationSeconds = await audioDurationSeconds(audioBlob.slice(0), durationMs)
  try {
    return await renderWithFfmpeg(imageBlob, audioBlob, durationSeconds)
  } catch (error) {
    console.warn('ffmpeg.wasm failed, falling back to MediaRecorder', error)
    return recordWithMediaRecorder(imageBlob, audioBlob)
  }
}

export function videoFilename(blob: Blob): string {
  return blob.type.includes('mp4') ? 'episode.mp4' : 'episode.webm'
}
