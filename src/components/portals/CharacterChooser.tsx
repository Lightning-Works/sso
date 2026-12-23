'use client'

import { CHARACTERS, characterById, sourceOf, thumbUrl } from '@/lib/portals/design/catalog'
import { PICKS, type Pick } from '@/lib/portals/design/types'

/** Step 1: every character in a grid. Chosen ones light up and go to the numbered places at the top. */
export function CharacterChooser({ picks, onChange }: { picks: Pick[]; onChange: (picks: Pick[]) => void }) {
  const place = new Map(picks.map((p, i) => [p.image, i + 1]))
  const toggle = (image: string) => {
    if (place.has(image)) onChange(picks.filter((p) => p.image !== image))
    else if (picks.length < PICKS) onChange([...picks, { image, clip: null }])
  }
  return (
    <>
      <ol className="lw-pick-tray">
        {Array.from({ length: PICKS }, (_, i) => {
          const c = picks[i] && characterById(picks[i].image)
          return (
            <li key={i}>
              {c ? (
                <button className="lw-pick-place" onClick={() => toggle(c.id)} aria-label={`Remove ${c.name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={thumbUrl(c.id)} alt="" />
                  <span className="lw-pick-number">{i + 1}</span>
                  <span className="lw-pick-name">{c.name}</span>
                </button>
              ) : (
                <div className="lw-pick-place empty"><span className="lw-pick-number">{i + 1}</span></div>
              )}
            </li>
          )
        })}
      </ol>
      <div className="lw-pick-grid">
        {CHARACTERS.map((c) => {
          const n = place.get(c.id)
          return (
            <button key={c.id} className="lw-pick-card" aria-pressed={!!n} disabled={!n && picks.length >= PICKS} onClick={() => toggle(c.id)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumbUrl(c.id)} alt="" loading="lazy" decoding="async" />
              {n && <span className="lw-pick-number">{n}</span>}
              <span className="lw-pick-name">{c.name}</span>
              <span className="lw-pick-source">{sourceOf(c)}</span>
            </button>
          )
        })}
      </div>
    </>
  )
}
