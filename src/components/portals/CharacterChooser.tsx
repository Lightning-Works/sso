'use client'

import { PanZoomEditor } from '@/components/PanZoom'
import { WHOLE } from '@/lib/panZoom'
import { BY_UNIVERSE, characterById, pictureUrl, sourceOf, thumbUrl } from '@/lib/portals/design/catalog'
import { PICKS, type Pick } from '@/lib/portals/design/types'
import { PORTAL_MIRROR_OPEN } from '@/lib/portals/mirror/destinations'

/** Step 1: every character in a grid. Chosen ones light up and go to the numbered places at the top, where they can be framed. */
export function CharacterChooser({ picks, onChange }: { picks: Pick[]; onChange: (picks: Pick[]) => void }) {
  const place = new Map(picks.map((p, i) => [p.image, i + 1]))
  const remove = (image: string) => onChange(picks.filter((p) => p.image !== image))
  const toggle = (image: string) => {
    if (place.has(image)) remove(image)
    else if (picks.length < PICKS) onChange([...picks, { image, clip: null, view: WHOLE }])
  }
  return (
    <>
      <ol className="lw-pick-tray">
        {Array.from({ length: PICKS }, (_, i) => {
          const pick = picks[i]
          const c = pick && characterById(pick.image)
          return (
            <li key={c?.id ?? i}>
              {c ? (
                <div className="lw-pick-place">
                  <PanZoomEditor view={pick.view} image={pictureUrl(c.id)} name={c.name} onChange={(view) => onChange(picks.map((p) => (p === pick ? { ...p, view } : p)))}>
                    <span className="lw-pick-number">{i + 1}</span>
                    <button type="button" className="lw-panzoom-button remove" aria-label={`Remove ${c.name}`} onClick={() => remove(c.id)}>×</button>
                  </PanZoomEditor>
                  <span className="lw-pick-name">{c.name}</span>
                </div>
              ) : (
                <div className="lw-pick-place empty"><span className="lw-pick-number">{i + 1}</span></div>
              )}
            </li>
          )
        })}
      </ol>
      {BY_UNIVERSE.map(({ universe, characters }) => (
        <section key={universe}>
          <h4 className="lw-pick-universe">{universe}</h4>
          <div className="lw-pick-grid">
            {characters.map((c) => {
              const n = place.get(c.id)
              return (
                <button key={c.id} className="lw-pick-card" aria-pressed={!!n} disabled={!n && picks.length >= PICKS} onClick={() => toggle(c.id)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={thumbUrl(c.id)} alt="" loading="lazy" decoding="async" />
                  {n && <span className="lw-pick-number">{n}</span>}
                  {/* For reviewing the set. Gone once the public can see this. */}
                  {!PORTAL_MIRROR_OPEN && <span className="lw-pick-id">#{c.number}</span>}
                  <span className="lw-pick-name">{c.name}</span>
                  <span className="lw-pick-source">{sourceOf(c)}</span>
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </>
  )
}
