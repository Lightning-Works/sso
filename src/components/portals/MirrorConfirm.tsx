'use client'

import { useState } from 'react'
import type { Pick } from '@/lib/portals/design/types'
import { GIFT_TEXT } from '@/lib/portals/config'
import { comesWithGift, type MirrorScreen, type MirrorView, type PortalCard } from '@/lib/portals/mirror/destinations'
import { signAsEvm, WrongAccountError } from '@/lib/wallets/evm'
import { shortenAddress } from '@/lib/wallets/types'
import { postJson } from './postJson'

const cancelled = (e: { code?: number; name?: string; message?: string }) => e?.code === 4001 || /reject|denied|cancel/i.test(`${e?.name} ${e?.message}`)

/** Step 3: choose the receiving wallet, sign as the Portal's owner, and watch it arrive. */
export function MirrorConfirm({ portal, destination, picks, result, onResult, onClose }: {
  portal: PortalCard
  destination: MirrorScreen['destinations'][number]
  picks: Pick[]
  /** Where this Portal stands on this chain, kept up to date by the parent. */
  result: MirrorView
  onResult: (view: MirrorView) => void
  onClose: () => void
}) {
  const [wallet, setWallet] = useState(destination.wallets[0] ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  /** The account to connect, while MetaMask's account picker is open. */
  const [choosing, setChoosing] = useState('')
  const [wrongAccount, setWrongAccount] = useState(false)

  const mirror = async () => {
    setBusy(true)
    setError('')
    setWrongAccount(false)
    try {
      const request = { tokenId: portal.tokenId, destination: destination.id, wallet, picks }
      const { message, at, owner } = await postJson<{ message: string; at: number; owner: string }>('/api/portals/mirror/challenge', request)
      const signature = await signAsEvm(owner, message, () => setChoosing(shortenAddress(owner)))
      setChoosing('')
      onResult(await postJson<MirrorView>('/api/portals/mirror', { ...request, at, signature }))
    } catch (e) {
      const err = e as Error & { shortMessage?: string }
      setWrongAccount(err instanceof WrongAccountError)
      if (!cancelled(err)) setError(err.shortMessage || err.message)
    }
    setChoosing('')
    setBusy(false)
  }

  return (
    <div>
      <div className="lw-row"><span className="lw-row-label">Tier</span><span className="lw-row-value">{portal.tier}</span></div>
      <div className="lw-row"><span className="lw-row-label">To</span><span className="lw-row-value">{destination.name}</span></div>
      {comesWithGift(portal, destination.id) && <div className="lw-row"><span className="lw-row-label">Comes with</span><span className="lw-row-value">{GIFT_TEXT}</span></div>}

      {result.state === 'mirrored' ? (
        <div className="lw-form">
          <p className="lw-success">Mirrored to {destination.name}</p>
          {result.link && <a className="lw-btn lw-btn-connect lw-mirror-center" href={result.link} target="_blank" rel="noopener">View it</a>}
          <button className="lw-btn lw-btn-primary" onClick={onClose}>Done</button>
        </div>
      ) : result.state === 'progress' ? (
        <div className="lw-form">
          <p className="lw-mirror-note"><span className="lw-dots">Mirroring</span></p>
          <button className="lw-btn lw-btn-connect lw-mirror-center" onClick={onClose}>Close</button>
        </div>
      ) : destination.wallets.length === 0 ? (
        <div className="lw-form">
          <p className="lw-mirror-note">You need a verified Solana wallet to receive it.</p>
          <a className="lw-btn lw-btn-primary" href="/account">Connect a wallet</a>
        </div>
      ) : (
        <div className="lw-form">
          <div role="radiogroup" aria-label="Receiving wallet" className="lw-choice-list">
            {destination.wallets.map((w) => (
              <button key={w} role="radio" aria-checked={w === wallet} className="lw-choice" disabled={busy} onClick={() => setWallet(w)}>{shortenAddress(w)}</button>
            ))}
          </div>
          <p className="lw-mirror-note">These 5 characters stay in this Portal forever. Each Portal can be mirrored to a chain once.</p>
          {error && <p className="lw-error" role="alert">{error}</p>}
          <button className="lw-btn lw-btn-primary" disabled={busy || !wallet} onClick={mirror}>
            {busy ? <span className="lw-dots">{choosing ? `Connect ${choosing} in MetaMask` : 'Check your wallet'}</span> : wrongAccount ? 'Connect account' : 'Mirror'}
          </button>
        </div>
      )}
    </div>
  )
}
