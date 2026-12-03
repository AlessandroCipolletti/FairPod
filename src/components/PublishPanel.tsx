import { useState } from 'react'
import { coverUrl, mediaUrl, patchEpisode, publishEpisode, reopenEpisode, uploadAsset } from '../lib/api'
import { buildStillVideo, videoFilename } from '../lib/video'
import type { Episode } from '../lib/types'

export function PublishPanel({ episode, onChange }: { episode: Episode; onChange: (episode: Episode) => void }) {
  const [title, setTitle] = useState(episode.title ?? '')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const master = episode.assets.find((asset) => asset.kind === 'master')

  async function saveTitle() {
    try {
      onChange(await patchEpisode(episode.id, { title }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the title')
    }
  }

  async function onCover(file: File) {
    setError('')
    setBusy(true)
    try {
      onChange(await uploadAsset(episode.id, file, 'cover', undefined, file.name))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the cover')
    } finally {
      setBusy(false)
    }
  }

  async function back() {
    setBusy(true)
    setError('')
    try {
      onChange(await reopenEpisode(episode.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reopen the episode')
    } finally {
      setBusy(false)
    }
  }

  async function publish() {
    if (!title.trim()) {
      setError('Add a title first.')
      return
    }
    if (!episode.hasCover || !master) {
      setError('A cover image and a master are required.')
      return
    }
    setBusy(true)
    setError('')
    try {
      setStatus('Building the still video…')
      const [imageResponse, audioResponse] = await Promise.all([
        fetch(coverUrl(episode.id, episode.updatedAt), { credentials: 'same-origin' }),
        fetch(mediaUrl(master.id), { credentials: 'same-origin' }),
      ])
      if (!imageResponse.ok || !audioResponse.ok) throw new Error('Could not load the cover or master')
      const video = await buildStillVideo(await imageResponse.blob(), await audioResponse.blob(), master.durationMs ?? undefined)
      setStatus('Uploading to YouTube…')
      const next = await publishEpisode(episode.id, video, title.trim(), videoFilename(video))
      onChange(next)
      setStatus('Published.')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Publishing failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="step-panel">
      <section className="card stack">
        <div>
          <p className="eyebrow">Step 3</p>
          <h1>Publish</h1>
        </div>
        <p className="muted">Add a title and cover, then publish the still-image video to YouTube.</p>
        <label className="field">
          <span>Title</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => void saveTitle()}
          />
        </label>
        <label className="field">
          <span>Cover image</span>
          <input type="file" accept="image/*" onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void onCover(file)
          }} />
        </label>
        {episode.hasCover ? <img className="cover" alt="" src={coverUrl(episode.id, episode.updatedAt)} /> : <p className="muted">No cover yet. The previous episode’s image is used when one exists.</p>}
        {master ? <audio controls src={mediaUrl(master.id)} /> : <p className="warn">Export a master before publishing.</p>}
        {episode.masterStale ? <p className="warn">The master is older than the timeline. Go back and export again.</p> : null}
        {status ? <p className="muted">{status}</p> : null}
        {error ? <p className="error">{error}</p> : null}
      </section>
      <footer className="step-footer">
        <button className="btn ghost" type="button" disabled={busy} onClick={() => void back()}>
          Back
        </button>
        <button className="btn primary" type="button" disabled={busy || episode.masterStale || !master || !episode.hasCover} onClick={() => void publish()}>
          {error ? 'Retry publish' : 'Publish to YouTube'}
        </button>
      </footer>
    </div>
  )
}
