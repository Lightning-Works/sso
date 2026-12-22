/**
 * The wallets a person has linked AND proven. Use this, never connected_wallets directly, for
 * anything that grants access or value. Needs a service-role client.
 *
 * WAX has no proof step yet, so WAX accounts are still taken on trust, but only if they look like
 * a WAX account name, so a WAX row can't smuggle in someone else's 0x or Solana address.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { proofKey } from './proof'

export interface TrustedWallet {
  chain_type: string
  wallet_address: string
}

const WAX_NAME = /^[a-z1-5.]{1,12}$/

export async function trustedWallets(db: SupabaseClient, userId: string, chain?: string): Promise<TrustedWallet[]> {
  const [linked, proofs] = await Promise.all([
    db.from('connected_wallets').select('chain_type, wallet_address').eq('user_id', userId),
    db.from('wallet_proofs').select('chain_type, wallet_address').eq('user_id', userId),
  ])
  // If either lookup fails, trust nothing.
  if (linked.error || proofs.error) return []
  const proven = new Set((proofs.data as TrustedWallet[]).map((p) => proofKey(p.chain_type, p.wallet_address)))
  return (linked.data as TrustedWallet[]).filter(
    (w) => (!chain || w.chain_type === chain) && ((w.chain_type === 'wax' && WAX_NAME.test(w.wallet_address)) || proven.has(proofKey(w.chain_type, w.wallet_address)))
  )
}
