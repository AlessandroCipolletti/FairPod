import { useEffect, useRef, useState } from 'react'
import { formatClock } from '../lib/audio'
import { clipLength, playTimeline, timelineDuration, type TimelinePlayback } from '../lib/mix'
import { EQ_PRESETS, type Asset, type Clip, type EqPreset } from '../lib/types'

const PIXELS_PER_SECOND = 64

export function TimelineEditor({
  clips,
  assets,
  preset,
  disabled,
  onChange,
  onPreset,
}: {
  clips: Clip[]
  assets: Asset[]
  preset: EqPreset
  disabled?: boolean
  onChange: (clips: Clip[]) => void
  onPreset: (preset: EqPreset) => void
}) {
  const [error, setError] = useState('')
  const [playing, setPlaying] = useState(false)
  const [playheadMs, setPlayheadMs] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const playbackRef = useRef<TimelinePlayback | null>(null)
  const frameRef = useRef(0)
  const total = timelineDuration(clips, assets)
  const selected = clips.find((clip) => clip.id === selectedId) ?? null
  const selectedAsset = selected ? assets.find((asset) => asset.id === selected.assetId) : undefined
  const selectedDuration = selectedAsset?.durationMs ?? selected?.outMs ?? 0

  useEffect(() => {
    if (selectedId && !clips.some((clip) => clip.id === selectedId)) setSelectedId(null)
  }, [clips, selectedId])

  useEffect(() => {
    return () => {
      cancelAnimationFrame(frameRef.current)
      playbackRef.current?.stop()
    }
  }, [])

  function update(id: string, patch: Partial<Clip>) {
    onChange(clips.map((clip) => (clip.id === id ? { ...clip, ...patch } : clip)))
  }

  function move(index: number, direction: -1 | 1) {
    const next = [...clips]
    const target = index + direction
    if (target < 0 || target >= next.length) return
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    onChange(next)
  }

  function stop() {
    cancelAnimationFrame(frameRef.current)
    playbackRef.current?.stop()
    playbackRef.current = null
    setPlaying(false)
    setPlayheadMs(0)
  }

  async function play() {
    setError('')
    stop()
    setPlaying(true)
    try {
      const playback = await playTimeline(clips, assets, preset)
      playbackRef.current = playback
      const tick = () => {
        if (playbackRef.current !== playback) return
        const elapsed = (playback.context.currentTime - playback.startAt) * 1000
        if (elapsed >= playback.duration * 1000) {
          stop()
          return
        }
        setPlayheadMs(Math.max(0, elapsed))
        frameRef.current = requestAnimationFrame(tick)
      }
      frameRef.current = requestAnimationFrame(tick)
    } catch (err) {
      stop()
      setError(err instanceof Error ? err.message : 'Could not play the timeline')
    }
  }

  let cursor = 0
  const blocks = clips.map((clip, index) => {
    const asset = assets.find((item) => item.id === clip.assetId)
    const length = clipLength(clip, asset)
    const start = cursor
    cursor += length
    return {
      clip,
      asset,
      length,
      start,
      index,
      width: Math.max(96, (length / 1000) * PIXELS_PER_SECOND),
    }
  })
  const playheadLeft = blocks.reduce((left, block) => {
    if (playheadMs <= block.start) return left
    const into = Math.min(playheadMs - block.start, block.length)
    const across = block.length === 0 ? 0 : (into / block.length) * block.width
    return playheadMs >= block.start + block.length ? left + block.width + 8 : left + across
  }, 0)
  const selectedIndex = selected ? clips.findIndex((clip) => clip.id === selected.id) : -1

  return (
    <section className="card timeline-card">
      <div className="section-head">
        <div>
          <h2>Timeline</h2>
          <p className="muted">Trim long takes, drop in replacements, and order the final mix.</p>
        </div>
        <div className="timeline-toolbar">
          <span className="clock">
            {playing ? formatClock(playheadMs) : '0:00'} / {formatClock(total)}
          </span>
          <button className="btn" type="button" disabled={disabled || clips.length === 0} onClick={() => (playing ? stop() : void play())}>
            {playing ? 'Stop' : 'Play'}
          </button>
        </div>
      </div>

      <div className="eq">
        {EQ_PRESETS.map((item) => (
          <button key={item.id} type="button" className={preset === item.id ? 'chip on' : 'chip'} onClick={() => onPreset(item.id)}>
            {item.label}
          </button>
        ))}
      </div>

      {clips.length === 0 ? (
        <div className="timeline-empty">
          <p className="muted">Add final takes, music, or sound effects from the library above.</p>
        </div>
      ) : (
        <div className="timeline-strip" role="list">
          {blocks.map((block) => {
            const { clip, asset, length } = block
            return (
              <button
                key={clip.id}
                type="button"
                role="listitem"
                className={`timeline-block kind-${asset?.kind ?? 'take'}${selectedId === clip.id ? ' selected' : ''}`}
                style={{ width: block.width }}
                disabled={disabled}
                onClick={() => setSelectedId(clip.id)}
              >
                <strong>{asset?.label || 'Clip'}</strong>
                <span>{formatClock(length)}</span>
              </button>
            )
          })}
          <div className="playhead" style={{ left: playheadLeft }} />
        </div>
      )}

      {selected && selectedIndex >= 0 ? (
        <div className="clip-inspector">
          <div className="clip-title">
            <strong>{selectedAsset?.label || 'Clip'}</strong>
            <span className="muted">{formatClock(clipLength(selected, selectedAsset))}</span>
          </div>
          <div className="clip-fields">
            <label>
              Start (s)
              <input
                type="number"
                min={0}
                step={0.1}
                value={(selected.inMs / 1000).toFixed(1)}
                disabled={disabled}
                onChange={(event) => update(selected.id, { inMs: Math.round(Number(event.target.value) * 1000) })}
              />
            </label>
            <label>
              End (s)
              <input
                type="number"
                min={0}
                step={0.1}
                value={((selected.outMs || selectedDuration) / 1000).toFixed(1)}
                disabled={disabled}
                onChange={(event) => update(selected.id, { outMs: Math.round(Number(event.target.value) * 1000) })}
              />
            </label>
            <label>
              Level
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={selected.gain}
                disabled={disabled}
                onChange={(event) => update(selected.id, { gain: Number(event.target.value) })}
              />
            </label>
          </div>
          <div className="asset-actions">
            <button className="btn ghost small" type="button" disabled={disabled || selectedIndex === 0} onClick={() => move(selectedIndex, -1)}>
              Move left
            </button>
            <button
              className="btn ghost small"
              type="button"
              disabled={disabled || selectedIndex === clips.length - 1}
              onClick={() => move(selectedIndex, 1)}
            >
              Move right
            </button>
            <button
              className="btn danger small"
              type="button"
              disabled={disabled}
              onClick={() => {
                onChange(clips.filter((item) => item.id !== selected.id))
                setSelectedId(null)
              }}
            >
              Remove
            </button>
          </div>
        </div>
      ) : clips.length > 0 ? (
        <p className="muted">Select a clip on the timeline to trim or reorder it.</p>
      ) : null}

      {error ? <p className="error">{error}</p> : null}
    </section>
  )
}
