import { useEffect, useState } from 'react'
import { attachFavorite, detachFavorite, listFavorites, mediaUrl, renameAsset, setAssetFavorite } from '../lib/api'
import { formatClock } from '../lib/audio'
import type { Asset, Episode } from '../lib/types'
import { EditableAssetLabel } from './EditableAssetLabel'

export function FavoritesModal({
  episode,
  busy,
  onClose,
  onChange,
}: {
  episode: Episode
  busy?: boolean
  onClose: () => void
  onChange: (episode: Episode) => void
}) {
  const [favorites, setFavorites] = useState<Asset[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [workingId, setWorkingId] = useState<number | null>(null)
  const attached = new Set(episode.assets.map((asset) => asset.id))

  useEffect(() => {
    let cancel = false
    setLoading(true)
    listFavorites()
      .then((data) => {
        if (!cancel) setFavorites(data.favorites)
      })
      .catch((err: Error) => {
        if (!cancel) setError(err.message)
      })
      .finally(() => {
        if (!cancel) setLoading(false)
      })
    return () => {
      cancel = true
    }
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function toggleAttached(asset: Asset) {
    setError('')
    setWorkingId(asset.id)
    try {
      const next = attached.has(asset.id)
        ? await detachFavorite(episode.id, asset.id)
        : await attachFavorite(episode.id, asset.id)
      onChange(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update this episode library')
    } finally {
      setWorkingId(null)
    }
  }

  async function toggleFavorite(asset: Asset) {
    setError('')
    setWorkingId(asset.id)
    try {
      const result = await setAssetFavorite(asset.id, false)
      setFavorites(result.favorites)
      if (result.purged && attached.has(asset.id)) {
        onChange({
          ...episode,
          assets: episode.assets.filter((item) => item.id !== asset.id),
          timeline: episode.timeline.filter((clip) => clip.assetId !== asset.id),
        })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update favorites')
    } finally {
      setWorkingId(null)
    }
  }

  async function saveLabel(asset: Asset, label: string) {
    setError('')
    setWorkingId(asset.id)
    try {
      const next = await renameAsset(episode.id, asset.id, label)
      onChange(next)
      setFavorites((current) => current.map((item) => (item.id === asset.id ? { ...item, label } : item)))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename that audio')
      throw err
    } finally {
      setWorkingId(null)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="card modal modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="favorites-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="section-head">
          <div>
            <p className="eyebrow">Shared library</p>
            <h2 id="favorites-title">Favorites</h2>
          </div>
          <button className="btn ghost small" type="button" onClick={onClose}>
            Close
          </button>
        </div>
        <p className="muted">Add favorite music and sound effects to this episode without duplicating the files.</p>
        {loading ? <p className="muted">Loading favorites…</p> : null}
        {!loading && favorites.length === 0 ? <p className="muted">No favorites yet. Star music or SFX from an episode library first.</p> : null}
        <ul className="asset-list">
          {favorites.map((asset) => {
            const inEpisode = attached.has(asset.id)
            const blocked = busy || workingId === asset.id
            return (
              <li key={asset.id} className="asset">
                <div className="asset-meta">
                  <EditableAssetLabel
                    value={asset.label || 'Untitled audio'}
                    disabled={blocked}
                    onSave={(label) => saveLabel(asset, label)}
                  />
                  <span className="muted">
                    {asset.kind === 'music' ? 'Music' : 'SFX'}
                    {asset.durationMs ? ` · ${formatClock(asset.durationMs)}` : ''}
                    {asset.prompt ? ` · ${asset.prompt}` : ''}
                  </span>
                </div>
                <audio controls preload="none" src={mediaUrl(asset.id)} />
                <div className="asset-actions">
                  <button className="btn ghost small" type="button" disabled={blocked} onClick={() => void toggleAttached(asset)}>
                    {inEpisode ? 'Remove from episode' : 'Add to episode'}
                  </button>
                  <button
                    className="btn ghost small"
                    type="button"
                    disabled={blocked}
                    onClick={() => void toggleFavorite(asset)}
                    title="Remove from favorites"
                  >
                    Unfavorite
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
        {error ? <p className="error">{error}</p> : null}
      </div>
    </div>
  )
}
