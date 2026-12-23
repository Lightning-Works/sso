'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { MAX_ZOOM, WHOLE, pan, viewStyle, zoomTo, type View } from '@/lib/panZoom'

const STEP = 1.2

/** A picture or video shown with a chosen framing. */
export function PanZoomView({ view, image, video, name = '' }: { view?: View; image: string; video?: string | null; name?: string }) {
  const style = viewStyle(view ?? WHOLE)
  return (
    <span className="lw-panzoom">
      {video
        ? <video key={video} src={video} poster={image} style={style} autoPlay loop muted playsInline aria-label={name} />
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={image} style={style} alt={name} draggable={false} />}
    </span>
  )
}

/** The same, and the user can drag it, scroll or pinch to zoom, or use the buttons. It can never show an empty edge. */
export function PanZoomEditor({ view = WHOLE, image, name, onChange, children }: { view?: View; image: string; name: string; onChange: (view: View) => void; children?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const whole = useRef<HTMLDivElement>(null)
  const now = useRef({ view, onChange })
  useEffect(() => { now.current = { view, onChange } })
  const fingers = useRef(new Map<number, { x: number; y: number }>())

  const set = (next: View) => {
    now.current.view = next
    now.current.onChange(next)
  }

  // React's own wheel handler can't stop the page from scrolling. On the outside, so it works over the buttons too.
  useEffect(() => {
    const el = whole.current!
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = box.current!.getBoundingClientRect()
      const { view: v } = now.current
      const next = zoomTo(v, v.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0025)), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height)
      now.current.view = next
      now.current.onChange(next)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const move = (e: React.PointerEvent) => {
    const before = fingers.current.get(e.pointerId)
    if (!before) return
    const r = box.current!.getBoundingClientRect()
    const after = { x: e.clientX, y: e.clientY }
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1]
    fingers.current.set(e.pointerId, after)
    let v = now.current.view
    if (other) {
      const gap = (p: { x: number; y: number }) => Math.hypot(p.x - other.x, p.y - other.y) || 1
      v = zoomTo(v, v.zoom * (gap(after) / gap(before)), ((after.x + other.x) / 2 - r.left) / r.width, ((after.y + other.y) / 2 - r.top) / r.height)
    }
    // Two fingers share the movement between them.
    const share = other ? 2 : 1
    set(pan(v, (after.x - before.x) / r.width / share, (after.y - before.y) / r.height / share))
  }
  const release = (e: React.PointerEvent) => { fingers.current.delete(e.pointerId) }

  return (
    <div ref={whole} className="lw-panzoom-editor">
      <div
        ref={box}
        className="lw-panzoom-drag"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={release}
      >
        <PanZoomView view={view} image={image} name={name} />
      </div>
      <button type="button" className="lw-panzoom-button out" aria-label={`Zoom out ${name}`} disabled={view.zoom <= 1} onClick={() => set(zoomTo(now.current.view, now.current.view.zoom / STEP))}>−</button>
      <button type="button" className="lw-panzoom-button in" aria-label={`Zoom in ${name}`} disabled={view.zoom >= MAX_ZOOM} onClick={() => set(zoomTo(now.current.view, now.current.view.zoom * STEP))}>+</button>
      {children}
    </div>
  )
}
