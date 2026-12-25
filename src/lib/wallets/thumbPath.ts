/**
 * Where a cached NFT picture lives in the public nft-thumbs bucket. Shared by the picture cache
 * (/api/nft-thumbs) and the holdings reader, so both agree on the name.
 * Bump THUMB_VERSION when the encoding changes, so old pictures are made again under a new name.
 * a5 = adaptive frame cap + limited concurrency.
 */
export const THUMB_VERSION = 'a5'
export const THUMB_BUCKET = 'nft-thumbs'

export function thumbPath(chain: string, id: string, mode = 'default'): string {
  const safe = id.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 200)
  const suffix = mode === 'boomerang' ? 'b' : ''
  return `${chain.toLowerCase().replace(/[^a-z0-9]/g, '')}/${safe}.${THUMB_VERSION}${suffix}.webp`
}
