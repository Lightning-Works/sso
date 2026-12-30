/**
 * Who owns each Portal, read straight from Ethereum. Server only.
 * Good for showing Portals. Anything that gives something away must check the owner again.
 */
import { parseAbi, type Hex } from 'viem'
import { evmClient } from '@/lib/evm/client'
import { PORTAL_CHAIN, PORTAL_CONTRACT, PORTAL_SUPPLY, portalImage, portalTier } from './config'

const ABI = parseAbi(['function ownerOf(uint256) view returns (address)'])
const FRESH_MS = 2 * 60 * 1000

let saved: { at: number; owners: Map<number, string> } | null = null
let loading: Promise<Map<number, string>> | null = null

async function load(): Promise<Map<number, string>> {
  const ids = Array.from({ length: PORTAL_SUPPLY }, (_, i) => i + 1)
  // allowFailure off: a partial answer would make someone's Portals vanish, so fail instead.
  const owners = await evmClient(PORTAL_CHAIN)!.multicall({
    allowFailure: false,
    batchSize: 8192,
    contracts: ids.map((id) => ({ address: PORTAL_CONTRACT as Hex, abi: ABI, functionName: 'ownerOf' as const, args: [BigInt(id)] as const })),
  })
  return new Map(ids.map((id, i) => [id, owners[i].toLowerCase()]))
}

async function portalOwners(): Promise<Map<number, string>> {
  if (saved && Date.now() - saved.at < FRESH_MS) return saved.owners
  loading ??= load().finally(() => { loading = null })
  try {
    const owners = await loading
    saved = { at: Date.now(), owners }
    return owners
  } catch (e) {
    if (saved) return saved.owners
    throw e
  }
}

export interface PortalRow {
  id: string
  contract_id: number
  token_id: string
  name: string
  description: string | null
  image_url: string
  animation_url: string | null
  attributes: { trait_type: string; value: string }[]
  owner: string
  /** Mirrors only: where it is and where to see it, when that isn't the collection's own chain. */
  chain?: string
  link?: string
}

/** The Portals these wallets hold, in the shape the LightningWorks Wallet uses for every NFT. */
export async function portalsOwnedBy(addresses: string[], contractId: number): Promise<PortalRow[]> {
  const mine = new Set(addresses.map((a) => a.toLowerCase()))
  if (![...mine].some((a) => /^0x[0-9a-f]{40}$/.test(a))) return []
  const rows: PortalRow[] = []
  for (const [id, owner] of await portalOwners()) {
    if (!mine.has(owner)) continue
    const tier = portalTier(id)
    rows.push({
      id: `portal-${id}`,
      contract_id: contractId,
      token_id: String(id),
      name: `LightningWorks Portal #${id}`,
      description: null,
      image_url: portalImage(tier),
      animation_url: null,
      attributes: [{ trait_type: 'Tier', value: tier }],
      owner,
    })
  }
  return rows
}
