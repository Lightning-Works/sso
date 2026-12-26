/** Where a finished Portal lives online. The NFT points here, so these never change. */
export const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://sso.lightningworks.io').replace(/\/+$/, '')
const path = (chain: string, network: string, tokenId: number) => `portals/${chain}/${network}/${tokenId}`

export const nftUrl = (chain: string, network: string, tokenId: number): string => `${SITE}/api/${path(chain, network, tokenId)}`
export const portalViewPath = (chain: string, network: string, tokenId: number): string => `/${path(chain, network, tokenId)}`
