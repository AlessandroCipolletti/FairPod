import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { deleteAsset, mediaUrl, renameAsset, reorderAssets, setAssetFavorite } from '../lib/api'
import { formatClock } from '../lib/audio'
import type { Asset, Episode, PendingAsset } from '../lib/types'
import { EditableAssetLabel } from './EditableAssetLabel'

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

function SortableAssetList({
  items,
  disabled,
  onReorder,
  renderItem,
}: {
  items: Asset[]
  disabled?: boolean
  onReorder: (next: Asset[]) => void
  renderItem: (
    asset: Asset,
    drag: {
      disabled: boolean
      onDragStart: (event: DragEvent) => void
      onDragEnd: () => void
    },
  ) => ReactNode
}) {
  const [dragId, setDragId] = useState<number | null>(null)
  const [overId, setOverId] = useState<number | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const positions = useRef(new Map<number, DOMRect>())

  useEffect(() => {
    const root = listRef.current
    if (!root) return
    for (const node of Array.from(root.querySelectorAll<HTMLElement>('[data-asset-id]'))) {
      const id = Number(node.dataset.assetId)
      if (!Number.isFinite(id)) continue
      const prev = positions.current.get(id)
      const next = node.getBoundingClientRect()
      if (prev) {
        const dx = prev.left - next.left
        const dy = prev.top - next.top
        if (dx || dy) {
          node.animate(
            [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
            { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
          )
        }
      }
      positions.current.set(id, next)
    }
  }, [items, dragId, overId])

  function moveItem(fromId: number, toId: number) {
    if (fromId === toId) return
    const from = items.findIndex((item) => item.id === fromId)
    const to = items.findIndex((item) => item.id === toId)
    if (from < 0 || to < 0) return
    const next = items.slice()
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    onReorder(next)
  }

  return (
    <ul className="asset-list" ref={listRef}>
      {items.map((asset) => {
        const dragging = dragId === asset.id
        const over = overId === asset.id && dragId !== null && dragId !== asset.id
        return (
          <li
            key={asset.id}
            data-asset-id={asset.id}
            className={['asset', dragging ? 'is-dragging' : '', over ? 'is-drag-over' : ''].filter(Boolean).join(' ')}
            onDragOver={(event) => {
              if (disabled || dragId === null) return
              event.preventDefault()
              setOverId(asset.id)
            }}
            onDrop={(event) => {
              event.preventDefault()
              if (disabled || dragId === null) return
              moveItem(dragId, asset.id)
              setDragId(null)
              setOverId(null)
            }}
          >
            {renderItem(asset, {
              disabled: Boolean(disabled),
              onDragStart: (event) => {
                if (disabled) return
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', String(asset.id))
                setDragId(asset.id)
              },
              onDragEnd: () => {
                setDragId(null)
                setOverId(null)
              },
            })}
          </li>
        )
      })}
    </ul>
  )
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

  async function saveLabel(asset: Asset, label: string) {
    if (!onChange) return
    setError('')
    onChange(await renameAsset(episode.id, asset.id, label))
  }

  async function persistOrder(groupItems: Asset[], nextGroup: Asset[]) {
    if (!onChange) return
    setError('')
    const groupIdSet = new Set(groupItems.map((asset) => asset.id))
    let cursor = 0
    const rebuilt: Asset[] = []
    for (const asset of episode.assets) {
      if (groupIdSet.has(asset.id)) rebuilt.push(nextGroup[cursor++])
      else rebuilt.push(asset)
    }
    onChange({ ...episode, assets: rebuilt })
    try {
      onChange(await reorderAssets(episode.id, nextGroup.map((asset) => asset.id)))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the new order')
      onChange(episode)
    }
  }

  return (
    <section className={compact ? 'library compact' : 'library stack'}>
      {groups.map((group) => {
        const items = episode.assets.filter((asset) => group.kinds.includes(asset.kind))
        const showPending = group.id === 'take' && pending.length > 0
        const empty = items.length === 0 && !showPending
        return (
          <div key={group.id} className="card">
            <div className="section-head">
              <h2>{group.title}</h2>
              <span className="muted">{items.length + (showPending ? pending.length : 0)}</span>
            </div>
            {empty ? <p className="muted">Nothing here yet.</p> : null}
            {showPending ? (
              <ul className="asset-list">
                {pending.map((item) => (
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
                ))}
              </ul>
            ) : null}
            {items.length > 0 ? (
              <SortableAssetList
                items={items}
                disabled={readOnly || busy}
                onReorder={(next) => void persistOrder(items, next)}
                renderItem={(asset, drag) => (
                  <>
                    <div className="asset-head">
                      {!readOnly ? (
                        <span
                          className="drag-handle"
                          title="Drag to reorder"
                          aria-hidden="true"
                          draggable={!drag.disabled}
                          onDragStart={drag.onDragStart}
                          onDragEnd={drag.onDragEnd}
                        >
                          ⋮⋮
                        </span>
                      ) : null}
                      <div className="asset-meta">
                        {readOnly ? (
                          <strong>{asset.label}</strong>
                        ) : (
                          <EditableAssetLabel
                            value={asset.label || 'Untitled audio'}
                            disabled={busy}
                            onSave={(label) => saveLabel(asset, label)}
                          />
                        )}
                        <span className="muted">
                          {asset.kind === 'music' || asset.kind === 'sfx' ? `${asset.kind === 'music' ? 'Music' : 'SFX'} · ` : ''}
                          {asset.durationMs ? formatClock(asset.durationMs) : 'Audio'}
                          {asset.transcriptText ? ' · Transcript saved' : ''}
                        </span>
                      </div>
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
                  </>
                )}
              />
            ) : null}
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
