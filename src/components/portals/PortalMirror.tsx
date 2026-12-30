'use client'

/** The Portal Mirror section. Every state shown here comes from the server; this never decides one itself. */
import { useCallback, useEffect, useState } from 'react'
import { GIFT_TEXT } from '@/lib/portals/config'
import { comesWithGift, type MirrorScreen, type MirrorView, type PortalCard } from '@/lib/portals/mirror/destinations'
import { PortalDesigner } from './PortalDesigner'

const LABEL: Record<MirrorView['state'], string> = { available: 'MIRROR', progress: 'IN PROGRESS', mirrored: 'ALREADY MIRRORED', unavailable: 'NOT READY' }
const WATCH_MS = 4000
const WATCH_TRIES = 150

async function load(tokenId?: number): Promise<MirrorScreen> {
  const res = await fetch(`/api/portals/mirror${tokenId ? `?tokenId=${tokenId}` : ''}`, { cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || "Your Portals couldn't be loaded.")
  return data
}

export function PortalMirror() {
  const [screen, setScreen] = useState<MirrorScreen | null>(null)
  const [error, setError] = useState('')
  const [choice, setChoice] = useState<{ tokenId: number; destination: MirrorView['destination'] } | null>(null)

  const refresh = useCallback(() => {
    setError('')
    load().then(setScreen, (e: Error) => setError(e.message))
  }, [])
  useEffect(refresh, [refresh])

  const replace = useCallback((card: PortalCard) => {
    setScreen((s) => s && { ...s, portals: s.portals.map((p) => (p.tokenId === card.tokenId ? card : p)) })
  }, [])

  // Watch Portals that are part-way until the chain has finished.
  const watching = (screen?.portals ?? []).filter((p) => p.mirrors.some((m) => m.state === 'progress')).map((p) => p.tokenId).join(',')
  useEffect(() => {
    if (!watching) return
    let tries = 0
    const timer = setInterval(async () => {
      if (++tries >= WATCH_TRIES) clearInterval(timer)
      for (const id of watching.split(',')) {
        const card = await load(Number(id)).then((s) => s.portals[0], () => null)
        if (card) replace(card)
      }
    }, WATCH_MS)
    return () => clearInterval(timer)
  }, [watching, replace])

  if (error) {
    return (
      <div className="lw-form">
        <p className="lw-error">{error}</p>
        <button className="lw-btn lw-btn-connect lw-mirror-center" onClick={refresh}>Try again</button>
      </div>
    )
  }
  if (!screen) return <p className="lw-mirror-note"><span className="lw-dots">Loading</span></p>
  if (screen.portals.length === 0) return <p className="lw-mirror-note">No Portals found in your connected wallets.</p>
  if (screen.destinations.length === 0) return <p className="lw-mirror-note">Portal Mirror isn&apos;t available right now.</p>

  const chosen = choice && screen.portals.find((p) => p.tokenId === choice.tokenId)
  const destination = choice && screen.destinations.find((d) => d.id === choice.destination)
  if (chosen && destination) {
    return (
      <PortalDesigner
        portal={chosen}
        destination={destination}
        result={chosen.mirrors.find((m) => m.destination === destination.id)!}
        onResult={(view) => replace({ ...chosen, mirrors: chosen.mirrors.map((m) => (m.destination === view.destination ? view : m)) })}
        onClose={() => setChoice(null)}
      />
    )
  }
  return (
      <div className="lw-mirror-grid">
        {screen.portals.map((portal) => {
          const spent = portal.mirrors.every((m) => m.state === 'mirrored')
          return (
            <div key={portal.tokenId} className={`lw-mirror-card${spent ? ' spent' : ''}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={portal.imageUrl} alt="" />
              <p className="lw-mirror-name">#{portal.tokenId}</p>
              <p className="lw-mirror-tier">{portal.tier}</p>
              {portal.mirrors.map((m) => (
                <div key={m.destination} className="lw-mirror-dest">
                  <span>{screen.destinations.find((d) => d.id === m.destination)?.name}</span>
                  {m.state === 'available' && comesWithGift(portal, m.destination) && <span className="lw-mirror-gift">+ {GIFT_TEXT}</span>}
                  {m.state === 'available' ? (
                    <button className="lw-btn lw-btn-primary" onClick={() => setChoice({ tokenId: portal.tokenId, destination: m.destination })}>{LABEL.available}</button>
                  ) : (
                    <strong className={`lw-mirror-state ${m.state}`}>{LABEL[m.state]}</strong>
                  )}
                </div>
              ))}
            </div>
          )
        })}
      </div>
  )
}
