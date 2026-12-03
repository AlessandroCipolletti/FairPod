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

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop())
    }
  }, [])

  async function start() {
    setError('')
    try {
      const stream = await openMicrophone(deviceId)
      const mime = preferredAudioMime()
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      chunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop())
        const type = recorder.mimeType || mime || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type })
        const durationMs = Date.now() - startedRef.current
        const filename = `recording.${extensionForMime(type)}`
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
