/** The Portal's still picture: its first character inside the frame. Server only. */
import sharp from 'sharp'
import { WHOLE, visible } from '@/lib/panZoom'
import { FRAME_HOLE } from './frame'
import type { PortalSlide } from './types'

const SIZE = 1024

export async function loadFile(url: string): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`portal file: HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

export async function drawCover(first: PortalSlide, frameLink: string): Promise<Buffer> {
  const inside = Math.round(SIZE * FRAME_HOLE)
  const circle = Buffer.from(`<svg width="${inside}" height="${inside}"><circle cx="50%" cy="50%" r="50%"/></svg>`)
  const [character, frame] = await Promise.all([loadFile(first.image), loadFile(frameLink)])
  const { width } = await sharp(character).metadata()
  const shown = visible(first.view ?? WHOLE)
  const size = Math.round(shown.size * width)
  const edge = (n: number) => Math.min(width - size, Math.round(n * width))
  const picture = await sharp(character).extract({ left: edge(shown.left), top: edge(shown.top), width: size, height: size }).resize(inside, inside).ensureAlpha().composite([{ input: circle, blend: 'dest-in' }]).png().toBuffer()
  return sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: picture, gravity: 'centre' }, { input: frame }]).webp({ quality: 90 }).toBuffer()
}
