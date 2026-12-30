/** Stores the art of the extra Portals that have been made, ready for them to be sent out. Server only. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { PORTAL_SUPPLY } from '../config'
import { permanentArt } from '../design/permanentArt'
import type { Destination } from './destinations'
import { extraPortal } from './extras'
import { vaultFor } from './vault'

const AT_ONCE = 4

export async function storeExtrasArt(db: SupabaseClient, destination: Destination): Promise<{ waiting: number }> {
  const vault = vaultFor(destination.id)
  if (!vault) return { waiting: 0 }
  const where = { dest_chain: destination.id, dest_network: vault.network }
  const { data, error } = await db.from('portal_art').select('token_id').match(where).not('uri', 'is', null)
  if (error) throw new Error(`portal_art: ${error.message}`)
  const stored = new Set(data.map((r) => r.token_id))
  const waiting = (await vault.items()).filter((i) => i.number > PORTAL_SUPPLY && i.status !== 'minting' && !stored.has(i.number))
  await Promise.all(waiting.slice(0, AT_ONCE).map(async ({ number }) => {
    const extra = await extraPortal(db, destination.id, vault.network, number)
    if (extra) await permanentArt(db, vault.api, { chain: destination.id, network: vault.network, tokenId: number, ...extra })
  }))
  return { waiting: waiting.length }
}
