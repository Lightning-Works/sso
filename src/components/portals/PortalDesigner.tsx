'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { characterById, pictureUrl } from '@/lib/portals/design/catalog'
import { PICKS, type ClipView, type DesignScreen, type Pick, type PortalSlide } from '@/lib/portals/design/types'
import type { MirrorScreen, MirrorView, PortalCard } from '@/lib/portals/mirror/destinations'
import { CharacterChooser } from './CharacterChooser'
import { ClipStudio } from './ClipStudio'
import { MirrorConfirm } from './MirrorConfirm'
import { PortalView } from './PortalView'
import { postJson } from './postJson'

const STEPS = ['Characters', 'Animate', 'Mirror']
const WATCH_MS = 6000
const SAVE_MS = 500

/** Everything between pressing MIRROR and the Portal being sent: choose 5, animate if wanted, then sign. */
export function PortalDesigner({ portal, destination, result, onResult, onClose }: {
  portal: PortalCard
  destination: MirrorScreen['destinations'][number]
  result: MirrorView
  onResult: (view: MirrorView) => void
  onClose: () => void
}) {
  const [screen, setScreen] = useState<DesignScreen | null>(null)
  const [step, setStep] = useState(0)
  const [error, setError] = useState('')
  const top = useRef<HTMLDivElement>(null)
  const where = { tokenId: portal.tokenId, destination: destination.id }

  const load = useCallback(() => {
    fetch(`/api/portals/design?tokenId=${portal.tokenId}&destination=${destination.id}`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || "This Portal couldn't be loaded.")
        setScreen(data)
      })
      .catch((e: Error) => setError(e.message))
  }, [portal.tokenId, destination.id])
  useEffect(load, [load])

  // Choices are kept on the server, so leaving and coming back loses nothing.
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; send: () => void } | null>(null)
  const change = (picks: Pick[]) => {
    setScreen((s) => s && { ...s, picks })
    if (waiting.current) clearTimeout(waiting.current.timer)
    const send = () => {
      waiting.current = null
      postJson('/api/portals/design', { ...where, picks }, 'PUT').then(() => setError(''), (e: Error) => setError(e.message))
    }
    waiting.current = { send, timer: setTimeout(send, SAVE_MS) }
  }
  useEffect(() => () => {
    if (!waiting.current) return
    clearTimeout(waiting.current.timer)
    waiting.current.send()
  }, [])

  const busy = !!screen?.clips.some((c) => c.status === 'unpaid' || c.status === 'making')
  useEffect(() => {
    if (!busy) return
    let asking = false
    const timer = setInterval(async () => {
      if (asking || document.hidden) return
      asking = true
      const data = await fetch('/api/portals/clips', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null), () => null)
      if (data) setScreen((s) => s && { ...s, clips: data.clips })
      asking = false
    }, WATCH_MS)
    return () => clearInterval(timer)
  }, [busy])

  if (!screen) {
    return error ? (
      <div className="lw-form">
        <p className="lw-error">{error}</p>
        <button className="lw-btn lw-btn-connect lw-mirror-center" onClick={() => { setError(''); load() }}>Try again</button>
      </div>
    ) : <p className="lw-mirror-note"><span className="lw-dots">Loading</span></p>
  }

  const { picks, clips } = screen
  const full = picks.length === PICKS
  const slides: PortalSlide[] = picks.map((p) => ({ name: characterById(p.image)!.name, image: pictureUrl(p.image), video: clips.find((c) => c.id === p.clip)?.video ?? null, view: p.view }))
  const addClip = (clip: ClipView) => setScreen((s) => s && { ...s, clips: [...s.clips.filter((c) => c.id !== clip.id), clip] })

  return (
    <div className="lw-designer" ref={top}>
      <div className="lw-designer-head">
        <h3 className="lw-section-title">Portal #{portal.tokenId}</h3>
        <button className="lw-btn lw-btn-connect" onClick={onClose}>Back</button>
      </div>
      <div className="lw-tabs" role="tablist">
        {STEPS.map((name, i) => (
          <button key={name} role="tab" aria-selected={step === i} className="lw-tab" disabled={i > 0 && !full} onClick={() => setStep(i)}>{i + 1}. {name}</button>
        ))}
      </div>
      {error && <p className="lw-error" role="alert">{error}</p>}
      {step === 0 && <CharacterChooser picks={picks} onChange={change} />}
      {step === 1 && (
        <ClipStudio picks={picks} clips={clips} price={screen.price} divigo={screen.divigo} onClip={addClip}
          onChoose={(image, clip) => change(picks.map((p) => (p.image === image ? { ...p, clip } : p)))} />
      )}
      {step < 2 && (
        <div className="lw-designer-next">
          <button className="lw-btn lw-btn-primary" disabled={!full} onClick={() => { setStep(step + 1); top.current?.scrollIntoView() }}>Next</button>
        </div>
      )}
      {step === 2 && (
        <div className="lw-designer-final">
          <PortalView tier={portal.tier} slides={slides} />
          <MirrorConfirm portal={portal} destination={destination} picks={picks} result={result} onResult={onResult} onClose={onClose} />
        </div>
      )}
    </div>
  )
}
