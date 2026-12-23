/** The portal_mirrors table (docs/portal-mirrors-migration.sql). Needs a service-role client. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { PORTAL_CHAIN, PORTAL_CONTRACT } from '../config'
import type { FinalPick } from '../design/picks'

export interface MirrorRecord {
  id: string
  token_id: number
  dest_chain: string
  dest_network: string
  user_id: string | null
  source_wallet: string
  dest_wallet: string
  message: string
  signature: string
  /** Null for the first test mirrors, made before owners could choose. */
  design: FinalPick[] | null
  status: 'releasing' | 'released'
  created_at: string
}

export type NewRecord = Omit<MirrorRecord, 'id' | 'status' | 'created_at'>

export interface Records {
  /** Null when this Portal already has a record for that chain. */
  open(row: NewRecord): Promise<MirrorRecord | null>
  /** Records for one chain: of one Portal, or every one still in progress. */
  find(chain: string, network: string, tokenId?: number): Promise<MirrorRecord[]>
  released(id: string, asset: string, signature: string | null): Promise<void>
  /** Only for a claim the vault refused, so nothing was released. */
  drop(id: string): Promise<void>
}

const SOURCE = { source_chain: PORTAL_CHAIN.toLowerCase(), source_contract: PORTAL_CONTRACT.toLowerCase() }

export function records(db: SupabaseClient): Records {
  const table = () => db.from('portal_mirrors')
  const check = (error: { message: string } | null) => {
    if (error) throw new Error(`portal_mirrors: ${error.message}`)
  }
  return {
    async open(row) {
      const { data, error } = await table().insert({ ...SOURCE, ...row }).select().single()
      if (error?.code === '23505') return null
      check(error)
      return data as MirrorRecord
    },
    async find(chain, network, tokenId) {
      const q = table().select().match({ ...SOURCE, dest_chain: chain, dest_network: network })
      const { data, error } = await (tokenId === undefined ? q.eq('status', 'releasing') : q.eq('token_id', tokenId))
      check(error)
      return data as MirrorRecord[]
    },
    async released(id, asset, signature) {
      const { error } = await table()
        .update({ status: 'released', dest_asset: asset, dest_signature: signature, updated_at: new Date().toISOString() })
        .eq('id', id)
      check(error)
    },
    async drop(id) {
      const { error } = await table().delete().eq('id', id).eq('status', 'releasing')
      check(error)
    },
  }
}
