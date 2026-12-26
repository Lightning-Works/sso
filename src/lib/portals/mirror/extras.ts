/**
 * The extra Portals: numbers above the Ethereum supply. GoBanq draws the tier when it makes one. Its 5 characters are
 * drawn here the first time it's looked up after that, saved, and never change. Server only.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { PortalTier } from '../config'
import type { FinalPick } from '../design/picks'
import { randomPicks } from '../design/randomPicks'
import { destinationById } from './destinations'
import { vaultFor, type Vault } from './vault'

export interface Extra { tier: PortalTier; design: FinalPick[] }

const vaultOf = (chain: string): Vault | null => {
  const destination = destinationById(chain)
  return destination ? vaultFor(destination.id) : null
}

/** Null until that extra has been made. */
export async function extraPortal(db: SupabaseClient, chain: string, network: string, tokenId: number, vault = vaultOf(chain)): Promise<Extra | null> {
  const key = { dest_chain: chain, dest_network: network, token_id: tokenId }
  const saved = async (): Promise<Extra | null> => {
    const { data, error } = await db.from('portal_extras').select('tier, design').match(key).maybeSingle()
    if (error) throw new Error(`portal_extras: ${error.message}`)
    return data
  }
  const known = await saved()
  if (known) return known
  if (vault?.network !== network) return null
  const [item] = await vault.items(tokenId)
  if (item?.number !== tokenId || item.status === 'minting') return null
  const { error } = await db.from('portal_extras').insert({ ...key, tier: item.tier, design: randomPicks() })
  // Someone else's draw got there first, so that one stands.
  if (error && error.code !== '23505') throw new Error(`portal_extras: ${error.message}`)
  return saved()
}
