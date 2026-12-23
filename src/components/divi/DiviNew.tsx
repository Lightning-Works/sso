'use client'

import { useState } from 'react'
import { Modal } from '@/components/Modal'
import { DiviCreate } from './DiviCreate'

/** The start of adding a Divi address anywhere: make a new one here, or carry on with one the user already has. */
export function DiviNew({ userId, haveLabel, onHave, onDone, onClose }: { userId: string; haveLabel: string; onHave: () => void; onDone: () => void; onClose: () => void }) {
  const [creating, setCreating] = useState(false)
  if (creating) return <DiviCreate userId={userId} onDone={onDone} onClose={onClose} />
  return (
    <Modal title="Divi address" onClose={onClose}>
      <div className="lw-form">
        <button type="button" className="lw-btn lw-btn-primary" onClick={() => setCreating(true)}>Make a new address</button>
        <button type="button" className="lw-btn lw-btn-connect" onClick={onHave}>{haveLabel}</button>
        <button type="button" className="lw-btn lw-btn-connect lw-mirror-center" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  )
}
