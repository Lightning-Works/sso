/** What a mirrored Portal's NFT says and shows. Public: wallets and marketplaces read it. Server only. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { PORTAL_CHAIN, PORTAL_CONTRACT, PORTAL_SUPPLY, portalImage, portalTier, type PortalTier } from '../config'
import { slides, type FinalPick } from './picks'
import type { PortalSlide } from './types'

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sso.lightningworks.io').replace(/\/+$/, '')
const path = (chain: string, network: string, tokenId: number) => `portals/${chain}/${network}/${tokenId}`

export const nftUrl = (chain: string, network: string, tokenId: number): string => `${SITE}/api/${path(chain, network, tokenId)}`
export const portalViewPath = (chain: string, network: string, tokenId: number): string => `/${path(chain, network, tokenId)}`

export interface FinishedPortal { tokenId: number; tier: PortalTier; design: FinalPick[] | null; slides: PortalSlide[] }

/** Null when that Portal hasn't been mirrored there. */
export async function finishedPortal(db: SupabaseClient, chain: string, network: string, id: string): Promise<FinishedPortal | null> {
  const tokenId = Number(id)
  if (!/^\d{1,4}$/.test(id) || tokenId < 1 || tokenId > PORTAL_SUPPLY) return null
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
    description: `A mirror of LightningWorks Portal #${p.tokenId} on Ethereum.`,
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
