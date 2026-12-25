/**
 * The player's game wallet: one proven Solana wallet the game treats as "theirs".
 * Chosen by the player; if none is chosen, their GoBanq Keys wallet (or one opened from LWB).
 * Needs a service-role client. Only a currently proven wallet can ever be the game wallet.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { trustedWallets } from './trusted'

const DEFAULT_PROVIDERS = ['gobanq', 'lwb']

export async function gameWalletAddress(db: SupabaseClient, userId: string): Promise<string | null> {
  const [proven, chosen, providers] = await Promise.all([
    trustedWallets(db, userId, 'solana'),
    db.from('game_wallets').select('wallet_address').eq('user_id', userId).maybeSingle(),
    db.from('connected_wallets').select('wallet_address, wallet_provider').eq('user_id', userId).eq('chain_type', 'solana'),
  ])
  const ok = new Set(proven.map((w) => w.wallet_address))
  const pick = chosen.data?.wallet_address
  if (pick && ok.has(pick)) return pick
  const fallback = (providers.data ?? []).find((w) => DEFAULT_PROVIDERS.includes(w.wallet_provider) && ok.has(w.wallet_address))
  return fallback?.wallet_address ?? null
}

export async function setGameWallet(db: SupabaseClient, userId: string, address: string): Promise<boolean> {
  const proven = await trustedWallets(db, userId, 'solana')
  if (!proven.some((w) => w.wallet_address === address)) return false
  const { error } = await db.from('game_wallets').upsert({ user_id: userId, chain: 'solana', wallet_address: address, set_at: new Date().toISOString() })
  return !error
}
