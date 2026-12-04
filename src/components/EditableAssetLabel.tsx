import { useEffect, useRef, useState } from 'react'

export function EditableAssetLabel({
  value,
  disabled,
  onSave,
}: {
  value: string
  disabled?: boolean
  onSave: (next: string) => Promise<void> | void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) setDraft(value)
  }, [editing, value])

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])

  async function commit() {
    const next = draft.trim()
    if (!next || next === value) {
      setDraft(value)
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      await onSave(next)
      setEditing(false)
    } catch {
      setDraft(value)
      setEditing(false)
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        className="asset-label-input"
        value={draft}
        disabled={saving || disabled}
        aria-label="Audio name"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            void commit()
          }
          if (event.key === 'Escape') {
            event.preventDefault()
            setDraft(value)
            setEditing(false)
          }
        }}
        onClick={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      />
    )
  }

  return (
    <button
      type="button"
      className="asset-label-button"
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation()
        if (!disabled) setEditing(true)
      }}
      title="Click to rename"
    >
      {value || 'Untitled audio'}
    </button>
  )
}
