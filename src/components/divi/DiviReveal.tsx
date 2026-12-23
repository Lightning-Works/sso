'use client'

import { useState, type FormEvent } from 'react'
import { CopyButton } from '@/components/CopyButton'
import { Modal } from '@/components/Modal'
import { openDiviWallet } from '@/lib/wallets/diviWallets'
import { DiviPhrase } from './DiviPhrase'

/** Shows an address's recovery phrase and private key once its password is typed. Closing forgets them. */
export function DiviReveal({ address, name, onClose }: { address: string; name: string; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [secret, setSecret] = useState<{ phrase: string; privateKey: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const opened = await openDiviWallet(address, password)
      if (opened) {
        setSecret({ phrase: opened.phrase, privateKey: opened.key.privateKey })
        setPassword('')
      } else setError('Wrong password.')
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  return (
    <Modal title={name} busy={busy} onClose={onClose}>
      {secret ? (
        <div className="lw-form">
          <p className="lw-mirror-note">Anyone who has these can take your DIVI.</p>
          <span className="lw-row-label">Recovery phrase</span>
          <DiviPhrase phrase={secret.phrase} />
          <div className="lw-mirror-center"><CopyButton text={secret.phrase} /></div>
          <span className="lw-row-label">Private key</span>
          <p className="lw-secret">{secret.privateKey}</p>
          <div className="lw-mirror-center"><CopyButton text={secret.privateKey} /></div>
          <button type="button" className="lw-btn lw-btn-primary" onClick={onClose}>Done</button>
        </div>
      ) : (
        <form className="lw-form" onSubmit={submit}>
          <input type="password" className="lw-input" value={password} placeholder="Wallet password" aria-label="Wallet password" autoComplete="current-password" autoFocus onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="lw-error" role="alert">{error}</p>}
          <button type="submit" className="lw-btn lw-btn-primary" disabled={busy || !password}>{busy ? <span className="lw-dots">Unlocking</span> : 'Show recovery phrase and private key'}</button>
          <button type="button" className="lw-btn lw-btn-connect lw-mirror-center" disabled={busy} onClick={onClose}>Cancel</button>
        </form>
      )}
    </Modal>
  )
}
