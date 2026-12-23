'use client'

import { useState, type FormEvent } from 'react'
import { CopyButton } from '@/components/CopyButton'
import { Modal } from '@/components/Modal'
import { newPhrase } from '@/lib/wallets/diviKeys'
import { saveDiviWallet } from '@/lib/wallets/diviWallets'
import { PASSWORD_MIN } from '@/lib/wallets/secretBox'
import { DiviPhrase } from './DiviPhrase'

type Step = 'name' | 'words' | 'check' | 'done'

/** Three different places in the phrase, in order. */
function placesToCheck(): number[] {
  const places = Array.from({ length: 12 }, (_, i) => i)
  const random = crypto.getRandomValues(new Uint32Array(3))
  return Array.from(random, (r) => places.splice(r % places.length, 1)[0]).sort((a, b) => a - b)
}

/** Makes a new Divi address: name and password, write down 12 words, prove it, done. */
export function DiviCreate({ userId, onDone, onClose }: { userId: string; onDone: () => void; onClose: () => void }) {
  const [step, setStep] = useState<Step>('name')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [phrase] = useState(newPhrase)
  const [places] = useState(placesToCheck)
  const [typed, setTyped] = useState(['', '', ''])
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submitName = (e: FormEvent) => {
    e.preventDefault()
    if (password.length < PASSWORD_MIN) return setError(`Use a password of at least ${PASSWORD_MIN} characters.`)
    if (password !== again) return setError("Those passwords don't match.")
    setError('')
    setStep('words')
  }

  const submitCheck = async (e: FormEvent) => {
    e.preventDefault()
    const words = phrase.split(' ')
    const wrong = places.find((place, i) => typed[i].trim().toLowerCase() !== words[place])
    if (wrong !== undefined) return setError(`Word ${wrong + 1} doesn't match.`)
    setBusy(true)
    setError('')
    try {
      setAddress(await saveDiviWallet(userId, phrase, password, name))
      setPassword('')
      setAgain('')
      setStep('done')
      onDone()
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  return (
    // Once the words are showing, a stray click outside mustn't lose them.
    <Modal title={step === 'done' ? 'Your new Divi address' : 'New Divi address'} busy={busy || step === 'words' || step === 'check'} onClose={onClose}>
      {step === 'name' && (
        <form className="lw-form" onSubmit={submitName}>
          <input type="text" className="lw-input" value={name} maxLength={60} placeholder="Label" aria-label="Label" autoComplete="off" autoFocus onChange={(e) => setName(e.target.value)} />
          <input type="password" className="lw-input" value={password} placeholder="Wallet password" aria-label="Wallet password" autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} />
          <input type="password" className="lw-input" value={again} placeholder="Wallet password again" aria-label="Wallet password again" autoComplete="new-password" onChange={(e) => setAgain(e.target.value)} />
          <p className="lw-mirror-note">You&apos;ll need this password to see your recovery phrase. Nobody can reset it.</p>
          {error && <p className="lw-error" role="alert">{error}</p>}
          <button type="submit" className="lw-btn lw-btn-primary">Next</button>
          <button type="button" className="lw-btn lw-btn-connect lw-mirror-center" onClick={onClose}>Cancel</button>
        </form>
      )}
      {step === 'words' && (
        <div className="lw-form">
          <p className="lw-mirror-note">Write these 12 words down in order. Anyone who has them can take your DIVI, and they&apos;re the only way back in if you forget your password.</p>
          <DiviPhrase phrase={phrase} />
          <div className="lw-mirror-center"><CopyButton text={phrase} /></div>
          <button type="button" className="lw-btn lw-btn-primary" onClick={() => setStep('check')}>I wrote them down</button>
          <button type="button" className="lw-btn lw-btn-connect lw-mirror-center" onClick={onClose}>Cancel</button>
        </div>
      )}
      {step === 'check' && (
        <form className="lw-form" onSubmit={submitCheck}>
          {places.map((place, i) => (
            <input key={place} type="text" className="lw-input" value={typed[i]} placeholder={`Word ${place + 1}`} aria-label={`Word ${place + 1}`} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus={i === 0}
              onChange={(e) => setTyped(typed.map((t, n) => (n === i ? e.target.value : t)))} />
          ))}
          {error && <p className="lw-error" role="alert">{error}</p>}
          <button type="submit" className="lw-btn lw-btn-primary" disabled={busy}>{busy ? <span className="lw-dots">Making your wallet</span> : 'Create address'}</button>
          <button type="button" className="lw-btn lw-btn-connect lw-mirror-center" disabled={busy} onClick={() => { setError(''); setStep('words') }}>Show the words again</button>
        </form>
      )}
      {step === 'done' && (
        <div className="lw-form">
          {name.trim() && <p className="lw-success">{name.trim()}</p>}
          <p className="lw-secret">{address}</p>
          <div className="lw-mirror-center"><CopyButton text={address} label="Copy address" /></div>
          <button type="button" className="lw-btn lw-btn-primary" onClick={onClose}>Done</button>
        </div>
      )}
    </Modal>
  )
}
