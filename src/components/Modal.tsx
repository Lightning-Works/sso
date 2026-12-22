'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** The shared pop-up panel. Escape or a click outside closes it, unless `busy`. Styled by .lw-modal in globals.css. */
export function Modal({ title, busy = false, onClose, children }: { title: string; busy?: boolean; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => { panel.current?.focus() }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  return createPortal(
    <div className="lw-modal-backdrop" onClick={() => { if (!busy) onClose() }}>
      <div ref={panel} className="lw-modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        <h3 className="lw-section-title">{title}</h3>
        {children}
      </div>
    </div>,
    document.body,
  )
}
