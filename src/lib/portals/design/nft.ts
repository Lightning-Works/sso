/** What a mirrored Portal's NFT says and shows. Public: wallets and marketplaces read it. Server only. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { PORTAL_CHAIN, PORTAL_CONTRACT, PORTAL_SUPPLY, PORTAL_TOTAL, portalImage, portalTier, type PortalTier } from '../config'
import { extraPortal } from '../mirror/extras'
import { SITE, nftUrl, portalViewPath } from './links'
import { slides, type FinalPick } from './picks'
import type { PortalSlide } from './types'

export interface FinishedPortal { tokenId: number; tier: PortalTier; design: FinalPick[] | null; slides: PortalSlide[] }

/** Null when that Portal hasn't been mirrored there, or is an extra that hasn't been made. */
export async function finishedPortal(db: SupabaseClient, chain: string, network: string, id: string): Promise<FinishedPortal | null> {
  const tokenId = Number(id)
  if (!/^\d{1,4}$/.test(id) || tokenId < 1 || tokenId > PORTAL_TOTAL) return null
  if (tokenId > PORTAL_SUPPLY) {
    const extra = await extraPortal(db, chain, network, tokenId)
    return extra && { tokenId, ...extra, slides: slides(extra.design) }
  }
  const { data, error } = await db.from('portal_mirrors').select('design').match({
    source_chain: PORTAL_CHAIN.toLowerCase(), source_contract: PORTAL_CONTRACT.toLowerCase(), token_id: tokenId, dest_chain: chain, dest_network: network,
  }).maybeSingle()
  if (error) throw new Error(`portal_mirrors: ${error.message}`)
  if (!data) return null
  return { tokenId, tier: portalTier(tokenId), design: data.design, slides: slides(data.design ?? []) }
}

export function nftJson(chain: string, network: string, p: FinishedPortal): object {
  const view = `${SITE}${portalViewPath(chain, network, p.tokenId)}`
  const image = p.design ? `${nftUrl(chain, network, p.tokenId)}/image` : `${SITE}${portalImage(p.tier)}`
  return {
    name: `LW Portal #${p.tokenId}`,
    description: p.tokenId > PORTAL_SUPPLY ? `LightningWorks Portal #${p.tokenId}.` : `A mirror of LightningWorks Portal #${p.tokenId} on Ethereum.`,
    image,
    ...(p.design && { animation_url: view, external_url: view }),
    attributes: [
      { trait_type: 'Tier', value: p.tier },
      ...(p.design ?? []).flatMap((c, i) => [
        { trait_type: `Character ${i + 1}`, value: c.name },
        { trait_type: `Character ${i + 1} from`, value: c.source },
        { trait_type: `Character ${i + 1} animated`, value: c.video ? 'Yes' : 'No' },
      ]),
    ],
    properties: {
      category: p.design ? 'html' : 'image',
      files: [
        { uri: image, type: 'image/webp' },
        ...(p.design ? [{ uri: view, type: 'text/html' }] : []),
        ...p.slides.flatMap((s) => [{ uri: s.image, type: 'image/webp' }, ...(s.video ? [{ uri: s.video, type: 'video/mp4' }] : [])]),
      ],
    },
  }
}
