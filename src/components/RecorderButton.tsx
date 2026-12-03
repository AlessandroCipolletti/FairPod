import { useEffect, useRef, useState } from 'react'
import { extensionForMime, formatClock, openMicrophone, preferredAudioMime } from '../lib/audio'

export function RecorderButton({
  label,
  liveLabel,
  deviceId,
  disabled,
  prominent,
  pending,
  pendingLabel,
  onRecordingChange,
  onComplete,
}: {
  label: string
  liveLabel: string
  deviceId: string
  disabled?: boolean
  prominent?: boolean
  pending?: boolean
  pendingLabel?: string
  onRecordingChange?: (recording: boolean) => void
  onComplete: (blob: Blob, durationMs: number, filename: string) => void
}) {
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState('')
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const startedRef = useRef(0)
  const timerRef = useRef<number | null>(null)
  const inputStreamRef = useRef<MediaStream | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
      cleanupCapture()
    }
  }, [])

  function cleanupCapture() {
    recorderRef.current?.stream.getTracks().forEach((track) => track.stop())
    inputStreamRef.current?.getTracks().forEach((track) => track.stop())
    inputStreamRef.current = null
    const context = audioContextRef.current
    audioContextRef.current = null
    if (context) void context.close()
  }

  async function start() {
    setError('')
    try {
      const input = await openMicrophone(deviceId)
      inputStreamRef.current = input

      // Mild compression keeps level steadier without browser AGC pumping.
      const context = new AudioContext()
      audioContextRef.current = context
      if (context.state === 'suspended') await context.resume()
      const source = context.createMediaStreamSource(input)
      const highpass = context.createBiquadFilter()
      highpass.type = 'highpass'
      highpass.frequency.value = 70
      const compressor = context.createDynamicsCompressor()
      compressor.threshold.value = -26
      compressor.knee.value = 12
      compressor.ratio.value = 3
      compressor.attack.value = 0.005
      compressor.release.value = 0.2
      const makeup = context.createGain()
      makeup.gain.value = 1.15
      const destination = context.createMediaStreamDestination()
      source.connect(highpass)
      highpass.connect(compressor)
      compressor.connect(makeup)
      makeup.connect(destination)

      const mime = preferredAudioMime()
      const recorder = new MediaRecorder(destination.stream, mime ? { mimeType: mime } : undefined)
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        const type = recorder.mimeType || mime || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type })
        const durationMs = Date.now() - startedRef.current
        const filename = `recording.${extensionForMime(type)}`
        cleanupCapture()
        onComplete(blob, durationMs, filename)
      }
      recorderRef.current = recorder
      startedRef.current = Date.now()
      setElapsed(0)
      recorder.start(250)
      setRecording(true)
      onRecordingChange?.(true)
      timerRef.current = window.setInterval(() => {
        setElapsed(Date.now() - startedRef.current)
      }, 200)
    } catch (err) {
      cleanupCapture()
      setError(err instanceof Error ? err.message : 'Could not start recording')
    }
  }

  function stop() {
    if (timerRef.current) window.clearInterval(timerRef.current)
    timerRef.current = null
    setRecording(false)
    onRecordingChange?.(false)
    recorderRef.current?.stop()
  }

  return (
    <div className={prominent ? 'recorder prominent' : 'recorder'}>
      {recording ? <span className="timer">{formatClock(elapsed)}</span> : null}
      <button
        className={recording ? 'btn rec live' : prominent ? 'btn rec' : 'btn'}
        type="button"
        disabled={Boolean(disabled) && !recording}
        onClick={recording ? stop : () => void start()}
      >
        {recording ? liveLabel : label}
      </button>
      {pending ? (
        <span className="recorder-pending" role="status" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          {pendingLabel ? <span className="muted">{pendingLabel}</span> : null}
        </span>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
    </div>
  )
}
