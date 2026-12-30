/** The NFT's own data, for wallets and marketplaces. Public, and only exists once a Portal has been mirrored. */
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { portalImage } from '@/lib/portals/config'
import { SITE, nftUrl, portalViewPath } from '@/lib/portals/design/links'
import { finishedPortal } from '@/lib/portals/design/nft'
import { nftJson } from '@/lib/portals/design/nftJson'

export async function GET(_: Request, { params }: { params: Promise<{ chain: string; network: string; tokenId: string }> }) {
  const { chain, network, tokenId } = await params
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const portal = await finishedPortal(db, chain, network, tokenId)
  if (!portal) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const view = `${SITE}${portalViewPath(chain, network, portal.tokenId)}`
  const image = portal.design ? `${nftUrl(chain, network, portal.tokenId)}/image` : `${SITE}${portalImage(portal.tier)}`
  return NextResponse.json(nftJson(portal, { image, view, site: view }), {
    headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' },
  })
}
