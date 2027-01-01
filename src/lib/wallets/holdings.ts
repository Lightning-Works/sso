/**
 * Read-only holdings for one wallet, shaped for apps (the game's Crypto tab).
 * Solana: one Helius DAS call returns SOL, tokens and NFTs together.
 * Every outside call has a timeout; lists are capped; only https images pass through.
 */

const HELIUS_KEY = process.env.HELIUS_API_KEY || process.env.NEXT_PUBLIC_HELIUS_API_KEY
const TIMEOUT_MS = 8000
export const CAPS = { wallets: 20, tokens: 100, nfts: 200 }
export const SOL_LOGO = 'https://assets.coingecko.com/coins/images/4128/large/solana.png'

export interface HeldToken { mint: string; symbol: string; name: string; amount: number; logo: string | null; source?: string | null }
export interface HeldNft { mint: string; name: string; image: string | null; collection: string | null; source?: string | null }
export interface SolanaHoldings { sol: number; tokens: HeldToken[]; nfts: HeldNft[] }

/** Only plain https links, never data:, javascript: or http. */
export function httpsOnly(url: unknown): string | null {
  if (typeof url !== 'string' || url.length > 2000) return null
  const fixed = url.startsWith('ipfs://') ? 'https://gateway.pinata.cloud/ipfs/' + url.slice(7) : url
  try {
    return new URL(fixed).protocol === 'https:' ? fixed : null
  } catch {
    return null
  }
}

/** Scam airdrops put a link or a "claim your reward" lure in the name. Real coins and NFTs don't. */
const SPAM = /(https?:|www\.|\.(com|io|xyz|net|org|app|gift|site|fun|top|online|live|club|pro|vip)\b|claim|airdrop|reward|voucher|visit|bonus|redeem|whitelist|fo[ru]? your?\b|\bfree\b|\$\d)/i
/** Extra lures that are only trusted inside a verified collection: "$GIFT", "BOME Drop", "JupPass", marketplace names. */
const LOOSE_NFT_SPAM = /(^\s*\$|\bdrop\b|pass\b|magic ?eden|\bjup|jupiter)/i
export const looksLikeSpam = (...texts: unknown[]) => texts.some((t) => typeof t === 'string' && SPAM.test(t))

const clean = (s: unknown, max = 80): string =>
  typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max) : ''

interface DasItem {
  id: string
  interface?: string
  burnt?: boolean
  compression?: { compressed?: boolean }
  content?: { metadata?: { name?: string; symbol?: string }; links?: { image?: string }; files?: { uri?: string; cdn_uri?: string; mime?: string }[] }
  grouping?: { group_key: string; group_value: string }[]
  token_info?: { symbol?: string; balance?: number; decimals?: number }
}

/** The art's own address (not the Helius CDN copy), for our picture cache to fetch. */
function original(item: DasItem): string | null {
  const files = item.content?.files ?? []
  const img = files.find((f) => f.mime?.startsWith('image/')) ?? files[0]
  return httpsOnly(img?.uri) ?? httpsOnly(item.content?.links?.image)
}

function image(item: DasItem): string | null {
  const files = item.content?.files ?? []
  const img = files.find((f) => f.mime?.startsWith('image/')) ?? files[0]
  return httpsOnly(img?.cdn_uri) ?? httpsOnly(img?.uri) ?? httpsOnly(item.content?.links?.image)
}

const LOGO_CACHE_MS = 6 * 3600_000
export interface TokenLogo { logo: string | null; source: string | null }
const logoCache = new Map<string, { at: number; pic: TokenLogo }>()

/** Each token's picture (Helius copy and the art's own address), from its on-chain metadata. Cached 6 hours. */
export async function tokenLogos(mints: string[]): Promise<Record<string, TokenLogo>> {
  const out: Record<string, TokenLogo> = {}
  const need: string[] = []
  for (const m of mints) {
    const hit = logoCache.get(m)
    if (hit && Date.now() - hit.at < LOGO_CACHE_MS) out[m] = hit.pic
    else need.push(m)
  }
  if (need.length && HELIUS_KEY) {
    const res = await fetch(`https://mainnet.helius-rpc.com/?api-key=${HELIUS_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({ jsonrpc: '2.0', id: 'logos', method: 'getAssetBatch', params: { ids: need } }),
    }).catch(() => null)
    const items: (DasItem | null)[] = res?.ok ? ((await res.json().catch(() => ({})))?.result ?? []) : []
    for (const item of items) {
      if (!item?.id) continue
      out[item.id] = { logo: image(item), source: original(item) }
      logoCache.set(item.id, { at: Date.now(), pic: out[item.id] })
    }
  }
  return out
}

export async function solanaHoldings(address: string): Promise<SolanaHoldings> {
  if (!HELIUS_KEY) throw new Error('solana_reader_not_configured')
  const res = await fetch(`https://mainnet.helius-rpc.com/?api-key=${HELIUS_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'holdings',
      method: 'getAssetsByOwner',
      params: {
        ownerAddress: address,
        page: 1,
        limit: 1000,
        displayOptions: { showFungible: true, showNativeBalance: true, showCollectionMetadata: false },
      },
    }),
  })
  if (!res.ok) throw new Error(`solana_reader_${res.status}`)
  const data = await res.json()
  const result = data?.result ?? {}
  const items: DasItem[] = Array.isArray(result.items) ? result.items : []
  const lamports = Number(result.nativeBalance?.lamports ?? 0)

  const tokens: HeldToken[] = []
  const nfts: HeldNft[] = []
  for (const item of items) {
    if (!item?.id || item.burnt) continue
    const iface = item.interface ?? ''
    if (looksLikeSpam(item.content?.metadata?.name, item.content?.metadata?.symbol, item.token_info?.symbol)) continue
    if (iface === 'FungibleToken' || iface === 'FungibleAsset') {
      const info = item.token_info ?? {}
      const decimals = Number(info.decimals ?? 0)
      const amount = Number(info.balance ?? 0) / 10 ** decimals
      if (!(amount > 0) || !Number.isFinite(amount) || tokens.length >= CAPS.tokens) continue
      tokens.push({
        mint: item.id,
        symbol: clean(info.symbol || item.content?.metadata?.symbol, 16) || item.id.slice(0, 4),
        name: clean(item.content?.metadata?.name) || item.id.slice(0, 8),
        amount,
        logo: image(item),
        source: original(item),
      })
    } else if (nfts.length < CAPS.nfts) {
      const collection = item.grouping?.find((g) => g.group_key === 'collection')?.group_value ?? null
      // Compressed NFTs outside any verified collection are almost always mass-dropped spam.
      if (item.compression?.compressed && !collection) continue
      if (!collection && LOOSE_NFT_SPAM.test(item.content?.metadata?.name ?? '')) continue
      nfts.push({
        mint: item.id,
        name: clean(item.content?.metadata?.name) || `NFT ${item.id.slice(0, 8)}`,
        image: image(item),
        collection,
        source: original(item),
      })
    }
  }
  return { sol: Number.isFinite(lamports) ? lamports / 1e9 : 0, tokens, nfts }
}
