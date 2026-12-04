import { useState } from 'react'
import { deleteAsset, mediaUrl, setAssetFavorite } from '../lib/api'
import { formatClock } from '../lib/audio'
import type { Asset, Episode, PendingAsset } from '../lib/types'

type LibraryGroup = {
  id: string
  title: string
  kinds: Asset['kind'][]
}

const DEFAULT_GROUPS: LibraryGroup[] = [
  { id: 'take', title: 'Takes', kinds: ['take'] },
  { id: 'performance', title: 'Production takes', kinds: ['performance'] },
  { id: 'generated', title: 'Music & sound effects', kinds: ['music', 'sfx'] },
]

function groupsForKinds(kinds?: Asset['kind'][]): LibraryGroup[] {
  if (!kinds || kinds.length === 0) return DEFAULT_GROUPS
  const selected = new Set(kinds)
  const groups: LibraryGroup[] = []
  for (const group of DEFAULT_GROUPS) {
    const matched = group.kinds.filter((kind) => selected.has(kind))
    if (matched.length > 0) groups.push({ ...group, kinds: matched })
  }
  return groups
}

export function Library({
  episode,
  kinds,
  readOnly,
  busy,
  compact,
  showMaster,
  pendingItems,
  onChange,
  onAdd,
  onTranscribe,
  onPromote,
  onFavoriteChange,
}: {
  episode: Episode
  kinds?: Asset['kind'][]
  readOnly?: boolean
  busy?: boolean
  compact?: boolean
  showMaster?: boolean
  pendingItems?: PendingAsset[]
  onChange?: (episode: Episode) => void
  onAdd?: (asset: Asset) => void
  onTranscribe?: (asset: Asset) => void
  onPromote?: (asset: Asset) => void
  onFavoriteChange?: (episode: Episode) => void
}) {
  const groups = groupsForKinds(kinds)
  const master = episode.assets.find((asset) => asset.kind === 'master')
  const [error, setError] = useState('')
  const pending = pendingItems ?? []

  async function remove(asset: Asset) {
    if (!onChange) return
    setError('')
    try {
      onChange(await deleteAsset(episode.id, asset.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete that file')
    }
  }

  async function toggleFavorite(asset: Asset) {
    if (!onFavoriteChange && !onChange) return
    setError('')
    try {
      const result = await setAssetFavorite(asset.id, !asset.isFavorite)
      const nextAssets = result.purged
        ? episode.assets.filter((item) => item.id !== asset.id)
        : episode.assets.map((item) =>
            item.id === asset.id ? { ...item, isFavorite: Boolean(result.asset?.isFavorite) } : item,
          )
      const next = { ...episode, assets: nextAssets }
      if (onFavoriteChange) onFavoriteChange(next)
      else onChange?.(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update favorite')
    }
  }

  return (
    <section className={compact ? 'library compact' : 'library stack'}>
      {groups.map((group) => {
        const items = episode.assets
          .filter((asset) => group.kinds.includes(asset.kind))
          .slice()
          .reverse()
        const showPending = group.id === 'take' && pending.length > 0
        const empty = items.length === 0 && !showPending
        return (
          <div key={group.id} className="card">
            <div className="section-head">
              <h2>{group.title}</h2>
              <span className="muted">{items.length + (showPending ? pending.length : 0)}</span>
            </div>
            {empty ? <p className="muted">Nothing here yet.</p> : null}
            <ul className="asset-list">
              {showPending
                ? pending.map((item) => (
                    <li key={item.id} className="asset asset-pending">
                      <div className="asset-meta">
                        <strong>{item.label}</strong>
                        <span className="muted">
                          {item.durationMs ? formatClock(item.durationMs) : 'Audio'} · Saving…
                        </span>
                      </div>
                      <div className="asset-pending-row" role="status" aria-live="polite">
                        <span className="spinner" aria-hidden="true" />
                        <span className="muted">Uploading and transcribing</span>
                      </div>
                    </li>
                  ))
                : null}
              {items.map((asset) => (
                <li key={asset.id} className="asset">
                  <div className="asset-meta">
                    <strong>{asset.label}</strong>
                    <span className="muted">
                      {asset.kind === 'music' || asset.kind === 'sfx' ? `${asset.kind === 'music' ? 'Music' : 'SFX'} · ` : ''}
                      {asset.durationMs ? formatClock(asset.durationMs) : 'Audio'}
                      {asset.transcriptText ? ' · Transcript saved' : ''}
                    </span>
                  </div>
                  <audio controls preload="none" src={mediaUrl(asset.id)} />
                  {readOnly ? null : (
                    <div className="asset-actions">
                      {onAdd ? (
                        <button className="btn ghost small" type="button" disabled={busy} onClick={() => onAdd(asset)}>
                          Add to timeline
                        </button>
                      ) : null}
                      {asset.kind === 'music' || asset.kind === 'sfx' ? (
                        <button
                          className={asset.isFavorite ? 'btn small favorite on' : 'btn ghost small favorite'}
                          type="button"
                          disabled={busy}
                          onClick={() => void toggleFavorite(asset)}
                          title={asset.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                        >
                          {asset.isFavorite ? '★ Favorited' : '☆ Favorite'}
                        </button>
                      ) : null}
                      {asset.kind === 'take' && onPromote ? (
                        <button
                          className="btn ghost small"
                          type="button"
                          disabled={busy}
                          onClick={() => onPromote(asset)}
                          title="Copy this take into production takes for post-production"
                        >
                          Promote to production
                        </button>
                      ) : null}
                      {asset.kind === 'take' && onTranscribe ? (
                        <button
                          className="btn ghost small"
                          type="button"
                          disabled={busy || !asset.transcriptText}
                          onClick={() => onTranscribe(asset)}
                          title={asset.transcriptText ? 'Append the saved transcript to the script' : 'No saved transcript yet'}
                        >
                          Add transcript
                        </button>
                      ) : null}
                      <button className="btn danger small" type="button" disabled={busy} onClick={() => void remove(asset)}>
                        {asset.kind === 'music' || asset.kind === 'sfx' ? 'Remove' : 'Delete'}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )
      })}
      {error ? <p className="error">{error}</p> : null}
      {showMaster && master ? (
        <div className="card">
          <h2>Master</h2>
          <audio controls preload="none" src={mediaUrl(master.id)} />
          {episode.masterStale ? <p className="warn">The timeline changed. Export the master again before publishing.</p> : null}
        </div>
      ) : null}
    </section>
  )
}
