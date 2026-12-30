/** Looks up a mirrored Portal. Public: anyone may see one. Server only. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { PORTAL_CHAIN, PORTAL_CONTRACT, PORTAL_SUPPLY, PORTAL_TOTAL, portalTier } from '../config'
import { extraPortal } from '../mirror/extras'
import type { FinishedPortal } from './nftJson'
import { slides } from './picks'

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
