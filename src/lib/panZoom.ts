/**
 * How a square picture is framed inside a square place. Any value here covers the place completely, so there can't be
 * an empty edge. Used by the screens and by the server when it draws the finished picture, so they always agree.
 */
export interface View {
  /** 0 = left edge, 1 = right edge. */
  x: number
  /** 0 = top edge, 1 = bottom edge. */
  y: number
  /** 1 = the whole picture. */
  zoom: number
}

export const WHOLE: View = { x: 0.5, y: 0.5, zoom: 1 }
export const MAX_ZOOM = 3

const between = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n))
const tidy = (n: number) => Math.round(n * 1e4) / 1e4

/** The nearest allowed view. Null when it isn't one at all. */
export function tidyView(v: unknown): View | null {
  if (v === undefined || v === null) return WHOLE
  const { x, y, zoom } = v as Record<string, unknown>
  if (![x, y, zoom].every((n) => typeof n === 'number' && Number.isFinite(n))) return null
  const z = tidy(between(zoom as number, 1, MAX_ZOOM))
  return z === 1 ? WHOLE : { x: tidy(between(x as number, 0, 1)), y: tidy(between(y as number, 0, 1)), zoom: z }
}

/** The part of the picture that shows, as fractions of its width. */
export function visible(v: View): { left: number; top: number; size: number } {
  const size = 1 / v.zoom
  return { left: v.x * (1 - size), top: v.y * (1 - size), size }
}

function viewOf(left: number, top: number, zoom: number): View {
  const room = 1 - 1 / zoom
  return room <= 0 ? WHOLE : { x: between(left / room, 0, 1), y: between(top / room, 0, 1), zoom }
}

/** Moves the picture by a distance given in widths of the place. */
export function pan(v: View, dx: number, dy: number): View {
  const { left, top, size } = visible(v)
  return viewOf(left - dx * size, top - dy * size, v.zoom)
}

/** Zooms while keeping one point still. `px`, `py` are where in the place, 0 to 1. */
export function zoomTo(v: View, zoom: number, px = 0.5, py = 0.5): View {
  const next = between(zoom, 1, MAX_ZOOM)
  const { left, top, size } = visible(v)
  return viewOf(left + px * (size - 1 / next), top + py * (size - 1 / next), next)
}

export function viewStyle(v: View): { transform: string } {
  const { left, top } = visible(v)
  const shift = (edge: number) => `${((1 - 1 / v.zoom) / 2 - edge) * 100}%`
  return { transform: `scale(${v.zoom}) translate(${shift(left)}, ${shift(top)})` }
}
