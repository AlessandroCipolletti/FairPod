import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { GeneratePanel } from '../components/GeneratePanel'
import { Library } from '../components/Library'
import { MicSelect, useMicrophone } from '../components/MicSelect'
import { PublishPanel } from '../components/PublishPanel'
import { RecorderButton } from '../components/RecorderButton'
import { TimelineEditor } from '../components/TimelineEditor'
import {
  getEpisode,
  markReady,
  mediaUrl,
  patchEpisode,
  transcribeAsset,
  updateDuration,
  uploadAsset,
  uploadMaster,
  coverUrl,
} from '../lib/api'
import { formatClock, probeDuration } from '../lib/audio'
import { downloadBlob, encodeWav, renderTimeline, timelineDuration } from '../lib/mix'
import type { Asset, Clip, Episode, EqPreset } from '../lib/types'

type DraftStep = 'script' | 'edit'

function signature(script: string, timeline: Clip[], preset: EqPreset) {
  return JSON.stringify({ script, timeline, preset })
}

function stepKey(id: number) {
  return `fairpod.draftStep.${id}`
}

function readStep(id: number): DraftStep {
  const value = sessionStorage.getItem(stepKey(id))
  return value === 'edit' ? 'edit' : 'script'
}

export function EpisodePage() {
  const params = useParams()
  const episodeId = Number(params.id)
  const mic = useMicrophone()
  const [episode, setEpisode] = useState<Episode | null>(null)
  const [script, setScript] = useState('')
  const [timeline, setTimeline] = useState<Clip[]>([])
  const [preset, setPreset] = useState<EqPreset>('flat')
  const [draftStep, setDraftStep] = useState<DraftStep>(() => readStep(episodeId))
  const [error, setError] = useState('')
  const [retry, setRetry] = useState<null | { label: string; kind: 'export' } | { label: string; kind: 'transcribe'; assetId: number }>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [recording, setRecording] = useState(false)
  const saved = useRef('')
  const hold = useRef(false)
  const draft = useRef({ script: '', timeline: [] as Clip[], preset: 'flat' as EqPreset })
  draft.current = { script, timeline, preset }

  function adopt(next: Episode, markSaved = false) {
    setEpisode(next)
    setScript(next.scriptText)
    setTimeline(next.timeline ?? [])
    const nextPreset = next.eq?.preset ?? 'flat'
    setPreset(nextPreset)
    if (markSaved) saved.current = signature(next.scriptText, next.timeline ?? [], nextPreset)
  }

  function goStep(next: DraftStep) {
    setDraftStep(next)
    sessionStorage.setItem(stepKey(episodeId), next)
  }

  useEffect(() => {
    setDraftStep(readStep(episodeId))
  }, [episodeId])

  useEffect(() => {
    let cancel = false
    getEpisode(episodeId)
      .then((next) => {
        if (!cancel) adopt(next, true)
      })
      .catch((err: Error) => {
        if (!cancel) setError(err.message)
      })
    return () => {
      cancel = true
    }
  }, [episodeId])

  useEffect(() => {
    if (!episode || episode.status !== 'draft' || busy || recording || hold.current) return
    const sig = signature(script, timeline, preset)
    if (sig === saved.current) return
    const timer = window.setTimeout(() => {
      patchEpisode(episode.id, { scriptText: script, timeline, eq: { preset } })
        .then((next) => {
          saved.current = sig
          setEpisode(next)
        })
        .catch((err: Error) => setError(err.message))
    }, 700)
    return () => window.clearTimeout(timer)
  }, [script, timeline, preset, busy, recording, episode])

  async function flush() {
    if (!episode || episode.status !== 'draft') return
    const current = draft.current
    const sig = signature(current.script, current.timeline, current.preset)
    if (sig === saved.current) return
    const next = await patchEpisode(episode.id, {
      scriptText: current.script,
      timeline: current.timeline,
      eq: { preset: current.preset },
    })
    saved.current = sig
    setEpisode(next)
  }

  async function withDurations(next: Episode) {
    let current = next
    for (const asset of next.assets) {
      const fresh = current.assets.find((item) => item.id === asset.id) ?? asset
      if (fresh.kind === 'cover' || fresh.kind === 'video' || fresh.durationMs) continue
      const ms = await probeDuration(mediaUrl(fresh.id))
      if (ms > 0) current = await updateDuration(current.id, fresh.id, ms)
    }
    return current
  }

  function keepDraft(next: Episode) {
    setEpisode(next)
    setTimeline(next.timeline ?? [])
    saved.current = signature(draft.current.script, next.timeline ?? [], draft.current.preset)
  }

  async function onTake(blob: Blob, durationMs: number, filename: string) {
    if (!episode) return
    hold.current = true
    setBusy(true)
    setError('')
    setRetry(null)
    setStatus('Saving take…')
    try {
      await flush()
      let next = await uploadAsset(episode.id, blob, 'take', durationMs, filename)
      next = await withDurations(next)
      const take = [...next.assets].reverse().find((asset) => asset.kind === 'take')
      setStatus('Transcribing…')
      if (!take) throw new Error('The take was not saved')
      next = await transcribeAsset(episode.id, take.id)
      adopt(next, true)
      setStatus('')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Could not save the take')
      try {
        const fresh = await getEpisode(episode.id)
        adopt(fresh, true)
        const take = [...fresh.assets].reverse().find((asset) => asset.kind === 'take')
        if (take) setRetry({ label: 'Retry transcription', kind: 'transcribe', assetId: take.id })
      } catch {
        /* keep the visible error */
      }
    } finally {
      hold.current = false
      setBusy(false)
    }
  }

  async function onPerformance(blob: Blob, durationMs: number, filename: string) {
    if (!episode) return
    hold.current = true
    setBusy(true)
    setError('')
    setStatus('Saving final take…')
    try {
      await flush()
      const next = await withDurations(await uploadAsset(episode.id, blob, 'performance', durationMs, filename))
      adopt(next, true)
      setStatus('')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Could not save the final take')
    } finally {
      hold.current = false
      setBusy(false)
    }
  }

  function addClip(asset: Asset) {
    setTimeline((clips) => [
      ...clips,
      {
        id: crypto.randomUUID(),
        assetId: asset.id,
        inMs: 0,
        outMs: asset.durationMs ?? 0,
        gain: 1,
      },
    ])
  }

  async function transcribe(asset: Asset) {
    if (!episode) return
    hold.current = true
    setBusy(true)
    setStatus('Transcribing…')
    setError('')
    setRetry(null)
    try {
      await flush()
      adopt(await transcribeAsset(episode.id, asset.id), true)
      setStatus('')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Transcription failed')
      setRetry({ label: 'Retry transcription', kind: 'transcribe', assetId: asset.id })
    } finally {
      hold.current = false
      setBusy(false)
    }
  }

  async function exportMaster() {
    if (!episode) return
    hold.current = true
    setBusy(true)
    setError('')
    setRetry(null)
    setStatus('Rendering master…')
    try {
      await flush()
      const buffer = await renderTimeline(draft.current.timeline, episode.assets, draft.current.preset)
      const wav = encodeWav(buffer)
      downloadBlob(wav, `fairpod-episode-${episode.id}.wav`)
      const next = await uploadMaster(episode.id, wav, Math.round(buffer.duration * 1000))
      adopt(await withDurations(next), true)
      setStatus('Master saved.')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Could not export the master')
      setRetry({ label: 'Retry export', kind: 'export' })
    } finally {
      hold.current = false
      setBusy(false)
    }
  }

  async function continueToPublish() {
    if (!episode) return
    hold.current = true
    setBusy(true)
    setError('')
    try {
      await flush()
      adopt(await markReady(episode.id), true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not continue to publish')
    } finally {
      hold.current = false
      setBusy(false)
    }
  }

  if (!episode) {
    return (
      <main className="shell">
        <p className="muted">{error || 'Loading episode…'}</p>
      </main>
    )
  }

  const master = episode.assets.find((asset) => asset.kind === 'master')
  const total = timelineDuration(timeline, episode.assets)
  const activeStep = episode.status === 'published' ? 'done' : episode.status === 'ready' ? 'publish' : draftStep
  const wide = activeStep === 'edit'

  return (
    <main className={wide ? 'shell shell-wide' : 'shell'}>
      <header className="topbar">
        <Link to="/" className="brand">
          FairPod
        </Link>
        <span className={`badge ${episode.status}`}>{episode.status}</span>
      </header>

      {episode.status !== 'published' ? (
        <nav className="stepper" aria-label="Episode steps">
          <span className={activeStep === 'script' ? 'step on' : 'step'}>1. Script</span>
          <span className={activeStep === 'edit' ? 'step on' : 'step'}>2. Edit</span>
          <span className={activeStep === 'publish' ? 'step on' : 'step'}>3. Publish</span>
        </nav>
      ) : null}

      {status ? <p className="status">{status}</p> : null}
      {error ? (
        <p className="error">
          {error}{' '}
          {retry ? (
            <button
              className="btn danger small"
              type="button"
              disabled={busy}
              onClick={() => {
                if (retry.kind === 'export') {
                  void exportMaster()
                  return
                }
                const asset = episode.assets.find((item) => item.id === retry.assetId)
                if (asset) void transcribe(asset)
              }}
            >
              {retry.label}
            </button>
          ) : null}
        </p>
      ) : null}

      {episode.status === 'published' ? (
        <Published episode={episode} />
      ) : episode.status === 'ready' ? (
        <PublishPanel
          episode={episode}
          onChange={(next) => {
            adopt(next, true)
            if (next.status === 'draft') goStep('edit')
          }}
        />
      ) : draftStep === 'script' ? (
        <div className="step-panel">
          <section className="card stack">
            <div className="section-head">
              <div>
                <p className="eyebrow">Step 1</p>
                <h1>Script</h1>
              </div>
              <MicSelect deviceId={mic.deviceId} devices={mic.devices} onEnable={() => void mic.enable()} onChange={mic.choose} />
            </div>
            <p className="muted">Record intermediate takes. Each take is transcribed and appended to the script.</p>
            {mic.error ? <p className="error">{mic.error}</p> : null}
            <textarea
              className="script"
              value={script}
              disabled={busy && status === 'Transcribing…'}
              onChange={(event) => setScript(event.target.value)}
              placeholder="Your episode script will grow here."
            />
            <div className="record-row">
              <RecorderButton
                prominent
                label="Record take"
                liveLabel="Stop take"
                deviceId={mic.deviceId}
                disabled={busy || recording}
                onRecordingChange={setRecording}
                onComplete={(blob, duration, filename) => void onTake(blob, duration, filename)}
              />
            </div>
          </section>

          <Library
            episode={episode}
            kinds={['take']}
            busy={busy}
            onChange={keepDraft}
            onTranscribe={(asset) => void transcribe(asset)}
          />

          <footer className="step-footer">
            <button className="btn primary" type="button" disabled={busy || recording || !script.trim()} onClick={() => goStep('edit')}>
              Continue to editing
            </button>
          </footer>
        </div>
      ) : (
        <div className="step-panel">
          <div className="edit-layout">
            <section className="card stack script-pane">
              <div className="section-head">
                <div>
                  <p className="eyebrow">Step 2</p>
                  <h1>Edit</h1>
                </div>
                <MicSelect deviceId={mic.deviceId} devices={mic.devices} onEnable={() => void mic.enable()} onChange={mic.choose} />
              </div>
              <p className="muted">
                Read the script and record as many final takes as you need. Re-record a bad sentence, then trim and replace it on the timeline.
              </p>
              {mic.error ? <p className="error">{mic.error}</p> : null}
              <textarea className="script script-readonly" value={script} readOnly />
              <div className="record-row">
                <RecorderButton
                  prominent
                  label="Record final take"
                  liveLabel="Stop recording"
                  deviceId={mic.deviceId}
                  disabled={busy || recording}
                  onRecordingChange={setRecording}
                  onComplete={(blob, duration, filename) => void onPerformance(blob, duration, filename)}
                />
              </div>
            </section>

            <div className="edit-side">
              <GeneratePanel
                episode={episode}
                deviceId={mic.deviceId}
                disabled={busy}
                onBusy={setBusy}
                onChange={(next) => {
                  void withDurations(next).then((filled) => keepDraft(filled))
                }}
              />
              <Library
                episode={episode}
                kinds={['performance', 'music', 'sfx']}
                busy={busy}
                compact
                onChange={keepDraft}
                onAdd={addClip}
              />
            </div>
          </div>

          <TimelineEditor
            clips={timeline}
            assets={episode.assets}
            preset={preset}
            disabled={busy}
            onChange={setTimeline}
            onPreset={setPreset}
          />

          <section className="card stack">
            <div className="section-head">
              <h2>Master</h2>
              <span className="muted">{formatClock(total)}</span>
            </div>
            <p className="muted">Export one mix from the timeline. Re-export replaces the previous master.</p>
            {master ? <audio controls preload="none" src={mediaUrl(master.id)} /> : null}
            {episode.masterStale ? <p className="warn">Export again. The timeline no longer matches the master.</p> : null}
            <button className="btn" type="button" disabled={busy || total <= 0} onClick={() => void exportMaster()}>
              Export master
            </button>
          </section>

          <footer className="step-footer">
            <button className="btn ghost" type="button" disabled={busy || recording} onClick={() => goStep('script')}>
              Back
            </button>
            <button
              className="btn primary"
              type="button"
              disabled={busy || recording || !episode.hasMaster || episode.masterStale}
              onClick={() => void continueToPublish()}
            >
              Continue to publish
            </button>
          </footer>
        </div>
      )}
    </main>
  )
}

function Published({ episode }: { episode: Episode }) {
  return (
    <div className="stack">
      <section className="card stack">
        <p className="eyebrow">Published</p>
        <h1>{episode.title || 'Untitled episode'}</h1>
        {episode.youtubeUrl ? (
          <a className="text-link" href={episode.youtubeUrl} target="_blank" rel="noreferrer">
            Open on YouTube
          </a>
        ) : null}
        {episode.hasCover ? <img className="cover" alt="" src={coverUrl(episode.id, episode.updatedAt)} /> : null}
        <textarea className="script" readOnly value={episode.scriptText} />
      </section>
      <Library episode={episode} readOnly showMaster />
    </div>
  )
}
