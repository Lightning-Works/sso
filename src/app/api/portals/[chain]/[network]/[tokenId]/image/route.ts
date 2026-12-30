/** The NFT's still picture: the first character inside the Portal's frame. */
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { portalImage } from '@/lib/portals/config'
import { drawCover } from '@/lib/portals/design/cover'
import { finishedPortal } from '@/lib/portals/design/nft'
import { frameUrl } from '@/lib/portals/design/frame'

export async function GET(request: Request, { params }: { params: Promise<{ chain: string; network: string; tokenId: string }> }) {
  const { chain, network, tokenId } = await params
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const portal = await finishedPortal(db, chain, network, tokenId)
  if (!portal) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  // Mirrored before characters could be chosen: the plain Portal.
  if (!portal.slides.length) return NextResponse.redirect(new URL(portalImage(portal.tier), request.url))
  const image = await drawCover(portal.slides[0], new URL(frameUrl(portal.tier), request.url).href)
  return new NextResponse(new Uint8Array(image), {
    headers: { 'Content-Type': 'image/webp', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=31536000, immutable' },
  })
}
