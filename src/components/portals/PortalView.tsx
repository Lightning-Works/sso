'use client'

import { useEffect, useRef, useState } from 'react'
import { WHOLE, viewStyle } from '@/lib/panZoom'
import { FRAME_HOLE, frameUrl } from '@/lib/portals/design/frame'
import type { PortalSlide } from '@/lib/portals/design/types'

const STILL_MS = 5000

/** A Portal with its characters taking turns inside. An animation plays once through, a still stays 5 seconds. */
export function PortalView({ tier, slides }: { tier: string; slides: PortalSlide[] }) {
  const [at, setAt] = useState(0)
  const now = slides.length ? at % slides.length : 0
  const videos = useRef<(HTMLVideoElement | null)[]>([])
  const next = () => setAt((n) => n + 1)
  const moving = !!slides[now]?.video

  useEffect(() => {
    const video = videos.current[now]
    // If a browser won't play it, treat it as a still.
    const timer = setTimeout(() => setAt((n) => n + 1), moving ? STILL_MS * 3 : STILL_MS)
    if (video) {
      video.currentTime = 0
      video.play().catch(() => {})
    }
    return () => clearTimeout(timer)
  }, [at, now, moving])

  return (
    <div className="lw-portal" style={{ '--lw-portal-hole': `${FRAME_HOLE * 100}%` } as React.CSSProperties}>
      <div className="lw-portal-inside">
        {slides.map((s, i) => s.video ? (
          <video key={s.video} ref={(el) => { videos.current[i] = el }} className={i === now ? 'on' : ''} style={viewStyle(s.view ?? WHOLE)} src={s.video} poster={s.image} muted playsInline preload="auto" onEnded={next} aria-label={s.name} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={s.image} className={i === now ? 'on' : ''} style={viewStyle(s.view ?? WHOLE)} src={s.image} alt={s.name} />
        ))}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lw-portal-frame" src={frameUrl(tier)} alt="" />
    </div>
  )
}
