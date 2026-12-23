/** A mirrored Portal on its own: what wallets and marketplaces open. Public. */
import { createClient } from '@supabase/supabase-js'
import { notFound } from 'next/navigation'
import { PortalView } from '@/components/portals/PortalView'
import { finishedPortal } from '@/lib/portals/design/nft'

export default async function PortalPage({ params }: { params: Promise<{ chain: string; network: string; tokenId: string }> }) {
  const { chain, network, tokenId } = await params
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const portal = await finishedPortal(db, chain, network, tokenId)
  if (!portal?.slides.length) notFound()
  return <main className="lw-portal-page"><PortalView tier={portal.tier} slides={portal.slides} /></main>
}
