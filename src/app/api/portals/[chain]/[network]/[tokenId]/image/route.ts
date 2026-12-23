/** The NFT's still picture: the first character inside the Portal's frame. */
import sharp from 'sharp'
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { WHOLE, visible } from '@/lib/panZoom'
import { finishedPortal } from '@/lib/portals/design/nft'
import { FRAME_HOLE, frameUrl } from '@/lib/portals/design/frame'

const SIZE = 1024

async function load(url: string | URL): Promise<Buffer> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`portal picture: HTTP ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

export async function GET(request: Request, { params }: { params: Promise<{ chain: string; network: string; tokenId: string }> }) {
  const { chain, network, tokenId } = await params
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const portal = await finishedPortal(db, chain, network, tokenId)
  if (!portal?.slides.length) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const inside = Math.round(SIZE * FRAME_HOLE)
  const circle = Buffer.from(`<svg width="${inside}" height="${inside}"><circle cx="50%" cy="50%" r="50%"/></svg>`)
  const [first, frame] = await Promise.all([load(portal.slides[0].image), load(new URL(frameUrl(portal.tier), request.url))])
  const { width } = await sharp(first).metadata()
  const shown = visible(portal.slides[0].view ?? WHOLE)
  const size = Math.round(shown.size * width)
  const edge = (n: number) => Math.min(width - size, Math.round(n * width))
  const picture = await sharp(first).extract({ left: edge(shown.left), top: edge(shown.top), width: size, height: size }).resize(inside, inside).ensureAlpha().composite([{ input: circle, blend: 'dest-in' }]).png().toBuffer()
  const image = await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: picture, gravity: 'centre' }, { input: frame }]).webp({ quality: 90 }).toBuffer()
  return new NextResponse(new Uint8Array(image), {
    headers: { 'Content-Type': 'image/webp', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=31536000, immutable' },
  })
}
