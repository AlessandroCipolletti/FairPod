import { useEffect, useRef } from 'react'

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  busy,
  onCancel,
  onConfirm,
}: {
  title: string
  body: string
  confirmLabel: string
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  useEffect(() => {
    function blockEnter(event: KeyboardEvent) {
      if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
      }
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', blockEnter, true)
    return () => window.removeEventListener('keydown', blockEnter, true)
  }, [onCancel])

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div
        className="card modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id="confirm-title">{title}</h2>
        <p>{body}</p>
        <div className="asset-actions">
          <button ref={cancelRef} className="btn" type="button" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button className="btn danger solid" type="button" disabled={busy} onClick={onConfirm}>
            {busy ? 'Deleting…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
