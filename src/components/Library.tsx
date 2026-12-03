import { useState } from 'react'
import { deleteAsset, mediaUrl } from '../lib/api'
import { formatClock } from '../lib/audio'
import type { Asset, Episode } from '../lib/types'

type LibraryGroup = {
  id: string
  title: string
  kinds: Asset['kind'][]
}

const DEFAULT_GROUPS: LibraryGroup[] = [
  { id: 'take', title: 'Takes', kinds: ['take'] },
  { id: 'performance', title: 'Final takes', kinds: ['performance'] },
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
  onChange,
  onAdd,
  onTranscribe,
}: {
  episode: Episode
  kinds?: Asset['kind'][]
  readOnly?: boolean
  busy?: boolean
  compact?: boolean
  showMaster?: boolean
  onChange?: (episode: Episode) => void
  onAdd?: (asset: Asset) => void
  onTranscribe?: (asset: Asset) => void
}) {
  const groups = groupsForKinds(kinds)
  const master = episode.assets.find((asset) => asset.kind === 'master')
  const [error, setError] = useState('')

  async function remove(asset: Asset) {
    if (!onChange) return
    setError('')
    try {
      onChange(await deleteAsset(episode.id, asset.id))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete that file')
    }
  }

  return (
    <section className={compact ? 'library compact' : 'library stack'}>
      {groups.map((group) => {
        const items = episode.assets
          .filter((asset) => group.kinds.includes(asset.kind))
          .slice()
          .reverse()
        return (
          <div key={group.id} className="card">
            <div className="section-head">
              <h2>{group.title}</h2>
              <span className="muted">{items.length}</span>
            </div>
            {items.length === 0 ? <p className="muted">Nothing here yet.</p> : null}
            <ul className="asset-list">
              {items.map((asset) => (
                <li key={asset.id} className="asset">
                  <div className="asset-meta">
                    <strong>{asset.label}</strong>
                    <span className="muted">
                      {asset.kind === 'music' || asset.kind === 'sfx' ? `${asset.kind === 'music' ? 'Music' : 'SFX'} · ` : ''}
                      {asset.durationMs ? formatClock(asset.durationMs) : 'Audio'}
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
                      {asset.kind === 'take' && onTranscribe ? (
                        <button className="btn ghost small" type="button" disabled={busy} onClick={() => onTranscribe(asset)}>
                          Add transcript
                        </button>
                      ) : null}
                      <button className="btn danger small" type="button" disabled={busy} onClick={() => void remove(asset)}>
                        Delete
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
