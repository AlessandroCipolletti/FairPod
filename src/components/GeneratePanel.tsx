import { useState } from 'react'
import { generateMusic, generateSfx, transcribePrompt } from '../lib/api'
import { extensionForMime, preferredAudioMime } from '../lib/audio'
import type { Episode } from '../lib/types'
import { RecorderButton } from './RecorderButton'

export function GeneratePanel({
  episode,
  deviceId,
  disabled,
  onChange,
  onBusy,
}: {
  episode: Episode
  deviceId: string
  disabled?: boolean
  onChange: (episode: Episode) => void
  onBusy: (busy: boolean) => void
}) {
  const [prompt, setPrompt] = useState('')
  const [mode, setMode] = useState<'music' | 'sfx'>('music')
  const [seconds, setSeconds] = useState(30)
  const [instrumental, setInstrumental] = useState(true)
  const [loop, setLoop] = useState(false)
  const [influence, setInfluence] = useState(0.3)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  async function speak(blob: Blob, _duration: number, filename: string) {
    setError('')
    setStatus('Transcribing prompt…')
    onBusy(true)
    try {
      const named = filename || `prompt.${extensionForMime(blob.type || preferredAudioMime())}`
      const result = await transcribePrompt(blob, named)
      if (result.text) setPrompt(result.text)
      setStatus('')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Could not transcribe the prompt. Record the prompt again to retry.')
    } finally {
      onBusy(false)
    }
  }

  async function generate() {
    const text = prompt.trim()
    if (!text) {
      setError('Write a prompt first.')
      return
    }
    setError('')
    setStatus(mode === 'music' ? 'Generating music…' : 'Generating sound effect…')
    onBusy(true)
    try {
      const next =
        mode === 'music'
          ? await generateMusic(episode.id, text, Math.round(seconds * 1000), instrumental)
          : await generateSfx(episode.id, text, seconds, loop, influence)
      onChange(next)
      setStatus('Saved to the library.')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Generation failed')
    } finally {
      onBusy(false)
    }
  }

  return (
    <section className="card stack">
      <h2>Generate audio</h2>
      <div className="segmented">
        <button type="button" className={mode === 'music' ? 'on' : ''} onClick={() => setMode('music')}>
          Music
        </button>
        <button type="button" className={mode === 'sfx' ? 'on' : ''} onClick={() => setMode('sfx')}>
          Sound effect
        </button>
      </div>
      <label className="field">
        <span>Prompt</span>
        <textarea rows={4} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Describe the music or sound" />
      </label>
      <RecorderButton
        label="Speak prompt"
        liveLabel="Stop prompt"
        deviceId={deviceId}
        disabled={disabled}
        onComplete={(blob, duration, filename) => void speak(blob, duration, filename)}
      />
      <label className="field inline">
        <span>Length in seconds</span>
        <input
          type="number"
          min={mode === 'music' ? 3 : 1}
          max={mode === 'music' ? 180 : 30}
          value={seconds}
          onChange={(event) => setSeconds(Number(event.target.value))}
        />
      </label>
      {mode === 'music' ? (
        <label className="check">
          <input type="checkbox" checked={instrumental} onChange={(event) => setInstrumental(event.target.checked)} />
          Instrumental only
        </label>
      ) : (
        <>
          <label className="check">
            <input type="checkbox" checked={loop} onChange={(event) => setLoop(event.target.checked)} />
            Loop smoothly
          </label>
          <label className="field">
            <span>Prompt influence {influence.toFixed(2)}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={influence}
              onChange={(event) => setInfluence(Number(event.target.value))}
            />
          </label>
        </>
      )}
      {status ? <p className="muted">{status}</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <button className="btn primary" type="button" disabled={disabled || !prompt.trim()} onClick={() => void generate()}>
        {error.startsWith('Generation') ? 'Retry' : 'Generate'}
      </button>
    </section>
  )
}
