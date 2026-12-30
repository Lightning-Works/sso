/** What a Portal's NFT says. The same words whether its files are on our site or on Arweave. */
import { PORTAL_SUPPLY, type PortalTier } from '../config'
import type { FinalPick } from './picks'
import type { PortalSlide } from './types'

export interface FinishedPortal { tokenId: number; tier: PortalTier; design: FinalPick[] | null; slides: PortalSlide[] }

/** Where its still picture, its moving page and its page on our site are. */
export interface NftLinks { image: string; view: string; site: string }

export function nftJson(p: FinishedPortal, links: NftLinks): object {
  const { image, view, site } = links
  return {
    name: `LW Portal #${p.tokenId}`,
    description: p.tokenId > PORTAL_SUPPLY ? `LightningWorks Portal #${p.tokenId}.` : `A mirror of LightningWorks Portal #${p.tokenId} on Ethereum.`,
    image,
    ...(p.design && { animation_url: view, external_url: site }),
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
