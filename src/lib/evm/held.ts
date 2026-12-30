/**
 * Which NFTs of a collection some wallets hold, read from the chain itself. Server only.
 * Every function throws if the chain can't be read: "couldn't check" must never look like "owns none".
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { parseAbi, type Hex } from 'viem'
import { isPortalContract } from '@/lib/portals/config'
import { portalsHeldBy } from '@/lib/portals/held'
import { evmClient } from './client'

const ABI = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function tokenOfOwnerByIndex(address, uint256) view returns (uint256)',
  'function ownerOf(uint256) view returns (address)',
])
const FRESH_MS = 2 * 60 * 1000
// About 900 reads per request, which every provider we use accepts.
const BATCH_BYTES = 32_768

const isEvm = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a)
// viem refuses mixed capitals that don't match an address's checksum, so addresses go in as lower case.
const lower = (a: string) => a.toLowerCase() as Hex
const evmOnly = (wallets: string[]) => [...new Set(wallets.filter(isEvm).map((w) => w.toLowerCase()))] as Hex[]

/** How many each wallet holds. */
async function balances(chain: string, contract: string, wallets: Hex[]): Promise<bigint[]> {
  const client = evmClient(chain)
  if (!client) throw new Error(`no connection for ${chain}`)
  return client.multicall({
    allowFailure: false,
    contracts: wallets.map((w) => ({ address: lower(contract), abi: ABI, functionName: 'balanceOf' as const, args: [w] as const })),
  })
}

export async function heldCount(chain: string, contract: string, wallets: string[]): Promise<number> {
  const mine = evmOnly(wallets)
  if (mine.length === 0) return 0
  return (await balances(chain, contract, mine)).reduce((sum, n) => sum + Number(n), 0)
}

// Some collections can't list a wallet's NFTs, so every known NFT's owner is read instead.
const sweeps = new Map<string, { at: number; owners: Promise<Map<string, string>> }>()

async function ownersOf(chain: string, contract: string, ids: string[]): Promise<Map<string, string>> {
  const results = await evmClient(chain)!.multicall({
    batchSize: BATCH_BYTES,
    contracts: ids.map((id) => ({ address: lower(contract), abi: ABI, functionName: 'ownerOf' as const, args: [BigInt(id)] as const })),
  })
  const owners = new Map<string, string>()
  results.forEach((r, i) => { if (r.status === 'success') owners.set(ids[i], r.result.toLowerCase()) })
  return owners
}

function sweep(chain: string, contract: string, knownIds: () => Promise<string[]>): Promise<Map<string, string>> {
  const key = `${chain}:${contract}`.toLowerCase()
  const saved = sweeps.get(key)
  if (saved && Date.now() - saved.at < FRESH_MS) return saved.owners
  const owners = knownIds().then((ids) => ownersOf(chain, contract, ids))
  sweeps.set(key, { at: Date.now(), owners })
  owners.catch(() => sweeps.delete(key))
  return owners
}

export async function heldTokenIds(chain: string, contract: string, wallets: string[], knownIds: () => Promise<string[]>): Promise<string[]> {
  const mine = evmOnly(wallets)
  if (mine.length === 0) return []
  const counts = await balances(chain, contract, mine)
  const total = counts.reduce((sum, n) => sum + Number(n), 0)
  if (total === 0) return []

  const slots = mine.flatMap((w, i) => Array.from({ length: Number(counts[i]) }, (_, n) => [w, BigInt(n)] as const))
  try {
    const ids = await evmClient(chain)!.multicall({
      allowFailure: false,
      batchSize: BATCH_BYTES,
      contracts: slots.map((args) => ({ address: lower(contract), abi: ABI, functionName: 'tokenOfOwnerByIndex' as const, args })),
    })
    return ids.map(String)
  } catch { /* this collection can't list them */ }

  const holders = new Set<string>(mine)
  const ids = [...(await sweep(chain, contract, knownIds))].filter(([, owner]) => holders.has(owner)).map(([id]) => id)
  // Finding none of them means the read failed. Finding some means a few aren't in our list yet.
  if (ids.length === 0) {
    sweeps.delete(`${chain}:${contract}`.toLowerCase())
    throw new Error(`holds ${total} but none could be listed`)
  }
  if (ids.length < total) console.warn(`${chain} ${contract}: found ${ids.length} of ${total} held NFTs`)
  return ids
}

/** Every stored NFT number of one of our collections. The database returns 1,000 rows at a time. */
export async function storedTokenIds(db: SupabaseClient, contractId: number): Promise<string[]> {
  const ids: string[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('lw_nft_data').select('token_id').eq('contract_id', contractId).order('id').range(from, from + 999)
    if (error) throw new Error(`stored NFTs: ${error.message}`)
    ids.push(...data.map((r) => r.token_id as string).filter((id) => /^\d+$/.test(id)))
    if (data.length < 1000) return ids
  }
}

export interface HeldNft {
  tokenId: string
  attributes: { trait_type?: string; value?: unknown }[]
}

/**
 * For benefit checks: the held NFTs with their traits, or null if this isn't one of our collections. A Portal counts on
 * every chain it's been mirrored to, so for Portals pass the person's Solana wallets too.
 */
export async function heldLwNfts(db: SupabaseClient, chain: string, contract: string, wallets: string[]): Promise<HeldNft[] | null> {
  if (!isEvm(contract) || !evmClient(chain)) return null
  const { data: found, error } = await db.from('lw_nft_contracts').select('id, chain').ilike('contract_address', contract)
  if (error) throw new Error(`collections: ${error.message}`)
  const ours = found.find((c) => (c.chain as string).toLowerCase() === chain.toLowerCase())
  if (!ours) return null
  if (isPortalContract(ours.chain, contract)) {
    return (await portalsHeldBy(wallets, ours.id)).map((p) => ({ tokenId: p.token_id, attributes: p.attributes }))
  }
  const ids = await heldTokenIds(chain, contract, wallets, () => storedTokenIds(db, ours.id))
  const traits = new Map<string, HeldNft['attributes']>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: e } = await db.from('lw_nft_data').select('token_id, attributes').eq('contract_id', ours.id).in('token_id', ids.slice(i, i + 200))
    if (e) throw new Error(`traits: ${e.message}`)
    for (const r of data) traits.set(r.token_id, r.attributes || [])
  }
  return ids.map((tokenId) => ({ tokenId, attributes: traits.get(tokenId) || [] }))
}
