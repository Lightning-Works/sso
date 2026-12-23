'use client'

import { useState } from 'react'
import { characterById, pictureUrl, sourceOf } from '@/lib/portals/design/catalog'
import { PROMPT_MAX, type ClipPrice, type ClipView, type Pick } from '@/lib/portals/design/types'
import { postJson } from './postJson'

/** Step 2: animate any of the 5, as many times as they like, and choose which version goes in. */
export function ClipStudio({ picks, clips, price, divigo, onChoose, onClip }: {
  picks: Pick[]
  clips: ClipView[]
  price: ClipPrice | null
  divigo: boolean
  onChoose: (image: string, clip: string | null) => void
  onClip: (clip: ClipView) => void
}) {
  return (
    <div className="lw-clip-list">
      {picks.map((pick, i) => (
        <ClipCard key={pick.image} number={i + 1} pick={pick} clips={clips.filter((c) => c.image === pick.image)} price={price} divigo={divigo}
          onChoose={(clip) => onChoose(pick.image, clip)} onClip={onClip} />
      ))}
    </div>
  )
}

function ClipCard({ number, pick, clips, price, divigo, onChoose, onClip }: {
  number: number
  pick: Pick
  clips: ClipView[]
  price: ClipPrice | null
  divigo: boolean
  onChoose: (clip: string | null) => void
  onClip: (clip: ClipView) => void
}) {
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const character = characterById(pick.image)!
  const ready = clips.filter((c) => c.status === 'ready')
  const making = clips.filter((c) => c.status === 'making')
  const failed = clips.filter((c) => c.status === 'failed')
  const unpaid = clips.filter((c) => c.status === 'unpaid').at(-1)
  const shown = ready.find((c) => c.id === pick.clip)

  const send = async (body: object) => {
    setBusy(true)
    setError('')
    try {
      const { clip } = await postJson<{ clip: ClipView }>('/api/portals/clips', body)
      onClip(clip)
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }

  return (
    <section className="lw-clip-card">
      <div className="lw-clip-view">
        {shown?.video
          ? <video key={shown.id} src={shown.video} poster={pictureUrl(pick.image)} autoPlay loop muted playsInline />
          // eslint-disable-next-line @next/next/no-img-element
          : <img src={pictureUrl(pick.image)} alt="" />}
        <span className="lw-pick-number">{number}</span>
      </div>
      <div className="lw-clip-side">
        <div>
          <h4 className="lw-clip-name">{character.name}</h4>
          <span className="lw-pick-source">{sourceOf(character)}</span>
        </div>
        {ready.length > 0 && (
          <div role="radiogroup" aria-label={`Version of ${character.name}`} className="lw-clip-versions">
            <button role="radio" aria-checked={!shown} className="lw-choice" onClick={() => onChoose(null)}>Still</button>
            {ready.map((c, i) => (
              <button key={c.id} role="radio" aria-checked={c.id === pick.clip} className="lw-choice" onClick={() => onChoose(c.id)}>Animation {i + 1}</button>
            ))}
          </div>
        )}
        {price && (
          <>
            <textarea className="lw-input lw-clip-prompt" value={prompt} maxLength={PROMPT_MAX} rows={3} aria-label={`What ${character.name} does`} placeholder={`What does ${character.name} do?`} onChange={(e) => setPrompt(e.target.value)} />
            <button className="lw-btn lw-btn-primary" disabled={busy || prompt.trim().length < 3} onClick={() => send({ image: pick.image, prompt })}>
              {busy ? <span className="lw-dots">Working</span> : price.divi ? `Animate for $${price.usd} (${price.divi} DIVI)` : 'Animate'}
            </button>
          </>
        )}
        {error && <p className="lw-error" role="alert">{error}</p>}
        {unpaid?.pay && <PayPanel key={unpaid.id} id={unpaid.id} pay={unpaid.pay} divigo={divigo} />}
        {making.map((c) => <p key={c.id} className="lw-mirror-note"><span className="lw-dots">Animating</span></p>)}
        {failed.map((c) => (
          <div key={c.id} className="lw-clip-failed">
            <p className="lw-error">That animation didn&apos;t work.</p>
            <button className="lw-btn lw-btn-connect" disabled={busy} onClick={() => send({ retry: c.id })}>Try again for free</button>
          </div>
        ))}
      </div>
    </section>
  )
}

function PayPanel({ id, pay, divigo }: { id: string; pay: { divi: string; address: string }; divigo: boolean }) {
  const [asked, setAsked] = useState<'' | 'busy' | 'sent'>('')
  const [error, setError] = useState('')
  const askDivigo = async () => {
    setAsked('busy')
    setError('')
    try {
      await postJson('/api/portals/clips', { divigo: id })
      setAsked('sent')
    } catch (e) {
      setError((e as Error).message)
      setAsked('')
    }
  }
  return (
    <div className="lw-pay">
      <CopyRow label="Send exactly" text={pay.divi} suffix=" DIVI" />
      <CopyRow label="To" text={pay.address} />
      {divigo && (
        <button className="lw-btn lw-btn-connect" disabled={asked !== ''} onClick={askDivigo}>
          {asked === 'sent' ? 'Approve it in Telegram' : asked ? <span className="lw-dots">Asking DiviGo</span> : 'Pay with DiviGo'}
        </button>
      )}
      {error && <p className="lw-error" role="alert">{error}</p>}
      <p className="lw-mirror-note"><span className="lw-dots">Waiting for payment</span></p>
    </div>
  )
}

function CopyRow({ label, text, suffix = '' }: { label: string; text: string; suffix?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard.writeText(text).then(() => {
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }, () => {})
  return (
    <div className="lw-pay-row">
      <span className="lw-row-label">{label}</span>
      <span className="lw-pay-value">{text}{suffix}</span>
      <button className="lw-btn lw-btn-connect" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  )
}
