import { useEffect, useRef, useState } from 'react'
import { coverUrl, mediaUrl, patchEpisode, publishEpisode, reopenEpisode, uploadAsset } from '../lib/api'
import { buildStillVideo, videoFilename } from '../lib/video'
import type { Episode } from '../lib/types'

export type PublishNav = {
  busy: boolean
  canPublish: boolean
  publishLabel: string
  back: () => void
  publish: () => void
}

export function PublishPanel({
  episode,
  onChange,
  onNavChange,
}: {
  episode: Episode
  onChange: (episode: Episode) => void
  onNavChange?: (nav: PublishNav | null) => void
}) {
  const [title, setTitle] = useState(episode.title ?? '')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const master = episode.assets.find((asset) => asset.kind === 'master')
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    setTitle(episode.title ?? '')
  }, [episode.id, episode.title])

  async function saveTitle() {
    try {
      onChangeRef.current(await patchEpisode(episode.id, { title }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the title')
    }
  }

  async function onCover(file: File) {
    setError('')
    setBusy(true)
    try {
      onChangeRef.current(await uploadAsset(episode.id, file, 'cover', undefined, file.name))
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
      onChangeRef.current(await reopenEpisode(episode.id))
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
      onChangeRef.current(next)
      setStatus('Published.')
    } catch (err) {
      setStatus('')
      setError(err instanceof Error ? err.message : 'Publishing failed')
    } finally {
      setBusy(false)
    }
  }

  const actionsRef = useRef({ back, publish })
  actionsRef.current = { back, publish }

  const canPublish = !busy && !episode.masterStale && Boolean(master) && episode.hasCover && Boolean(title.trim())
  const publishLabel = error ? 'Retry publish' : 'Publish to YouTube'

  useEffect(() => {
    onNavChange?.({
      busy,
      canPublish,
      publishLabel,
      back: () => actionsRef.current.back(),
      publish: () => actionsRef.current.publish(),
    })
    return () => onNavChange?.(null)
  }, [busy, canPublish, publishLabel, onNavChange])

  return (
    <div className="step-panel">
      <section className="card stack">
        <div>
          <p className="eyebrow">Step 4</p>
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
    </div>
  )
}
