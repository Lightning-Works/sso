/**
 * Who holds the mirrored Portals now, read from their own chain, so a sold one counts for its new owner. Server only.
 * Throws if it can't be read: "couldn't check" must never look like "owns none".
 */
import { base58 } from '@scure/base'
import { SOLANA_RPC } from '@/lib/blockchain/rpc'
import { nftUrl } from '../design/links'
import type { PortalRow } from '../owners'
import { DESTINATIONS } from './destinations'
import { vaultFor, type VaultItem } from './vault'

const FRESH_MS = 2 * 60 * 1000
const RPCS: Record<string, string[]> = {
  mainnet: [SOLANA_RPC, 'https://api.mainnet-beta.solana.com'],
  devnet: ['https://api.devnet.solana.com'],
}

interface Held { item: VaultItem; owner: string }
const saved = new Map<string, { at: number; held: Promise<Held[]> }>()

/** The owner is bytes 1 to 33 of a Metaplex Core NFT. Null once it's burned. */
async function solanaOwners(network: string, assets: string[]): Promise<(string | null)[]> {
  let last: unknown
  for (const url of RPCS[network] ?? []) {
    try {
      const owners: (string | null)[] = []
      for (let i = 0; i < assets.length; i += 100) {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [assets.slice(i, i + 100), { encoding: 'base64', commitment: 'confirmed', dataSlice: { offset: 0, length: 33 } }] }),
          signal: AbortSignal.timeout(10_000),
        })
        const accounts = (await res.json()).result?.value as ({ data: [string, string] } | null)[] | undefined
        if (!accounts) throw new Error(`HTTP ${res.status}`)
        for (const a of accounts) {
          const bytes = a && Buffer.from(a.data[0], 'base64')
          owners.push(bytes && bytes.length === 33 && bytes[0] === 1 ? base58.encode(bytes.subarray(1)) : null)
        }
      }
      return owners
    } catch (e) {
      last = e
    }
  }
  throw new Error(`mirrored Portals not read: ${(last as Error)?.message ?? 'no connection'}`)
}

function allHeld(destination: (typeof DESTINATIONS)[number]['id']): Promise<Held[]> {
  const vault = vaultFor(destination)
  if (!vault) return Promise.resolve([])
  const key = `${destination}:${vault.network}`
  const known = saved.get(key)
  if (known && Date.now() - known.at < FRESH_MS) return known.held
  const held = (async () => {
    const out = (await vault.items()).filter((i) => i.status === 'released' || i.status === 'releasing')
    const owners = await solanaOwners(vault.network, out.map((i) => i.asset))
    return out.flatMap((item, i) => (owners[i] ? [{ item, owner: owners[i] }] : []))
  })()
  saved.set(key, { at: Date.now(), held })
  held.catch(() => saved.delete(key))
  return held
}

/** The mirrored Portals these wallets hold. Test-network ones only when asked for: they never earn anything. */
export async function mirroredPortalsOwnedBy(addresses: string[], contractId: number, { test = false } = {}): Promise<PortalRow[]> {
  const mine = new Set(addresses.filter((a) => !a.startsWith('0x')))
  if (mine.size === 0) return []
  const rows: PortalRow[] = []
  for (const destination of DESTINATIONS) {
    const vault = vaultFor(destination.id)
    if (!vault || (vault.network !== 'mainnet' && !test)) continue
    const { network } = vault
    for (const { item, owner } of await allHeld(destination.id)) {
      if (!mine.has(owner)) continue
      rows.push({
        id: `portal-${destination.id}-${item.number}`,
        contract_id: contractId,
        token_id: String(item.number),
        name: `LightningWorks Portal #${item.number}`,
        description: null,
        image_url: `${nftUrl(destination.id, network, item.number)}/image`,
        animation_url: null,
        attributes: [{ trait_type: 'Tier', value: item.tier }],
        owner,
        chain: network === 'mainnet' ? destination.name : `${destination.name} test network`,
        link: vault.link(item),
      })
    }
  }
  return rows
}
