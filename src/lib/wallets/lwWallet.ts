/**
 * The person's ONE LightningWorks wallet: a self-custody GoBanq Keys Solana wallet, the same address
 * in the game, on LW-SSO and in Telegram. Payouts only ever go here.
 *
 * Stored as the connected_wallets row with wallet_provider 'gobanq' (at most one per account, and an
 * address belongs to one account only: enforced by docs/lw-wallet-migration.sql), and it only counts
 * once wallet_proofs holds a signed proof for it. Needs a service-role client.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

export const LW_WALLET_PROVIDER = 'gobanq'
/** Replacing an existing wallet needs a sign-in this recent. */
export const REPLACE_SIGNIN_MS = 10 * 60_000

/** The proven LightningWorks wallet address, or null. */
export async function lwWalletAddress(db: SupabaseClient, userId: string): Promise<string | null> {
  const { data, error } = await db.from('connected_wallets')
    .select('wallet_address').eq('user_id', userId).eq('chain_type', 'solana').eq('wallet_provider', LW_WALLET_PROVIDER).limit(1)
  const address = !error && data?.[0]?.wallet_address
  if (!address) return null
  const proof = await db.from('wallet_proofs').select('wallet_address')
    .eq('user_id', userId).eq('chain_type', 'solana').eq('wallet_address', address).limit(1)
  return !proof.error && proof.data?.length ? address : null
}

/** The LW-SSO account linked to a Telegram user, through a VERIFIED DiviGo link only. */
export async function userByTelegram(db: SupabaseClient, telegramId: string): Promise<string | null> {
  if (!/^\d{1,20}$/.test(telegramId)) return null
  const { data, error } = await db.from('divigo_links').select('user_id')
    .eq('telegram_id', telegramId).not('verified_at', 'is', null).limit(2)
  // Two accounts claiming one Telegram user: trust neither.
  return !error && data?.length === 1 ? data[0].user_id : null
}

export type SaveResult =
  | { ok: true; isNew: boolean }
  | { ok: false; reason: 'has_other_wallet' | 'taken' | 'failed'; existing?: string }

/**
 * Saves an address whose signature the caller has ALREADY checked. Refuses to replace a different
 * LightningWorks wallet unless allowReplace (the website, after a fresh sign-in).
 */
export async function saveLwWallet(db: SupabaseClient, userId: string, address: string, allowReplace: boolean): Promise<SaveResult> {
  const mine = await db.from('connected_wallets').select('id, wallet_address')
    .eq('user_id', userId).eq('wallet_provider', LW_WALLET_PROVIDER)
  if (mine.error) return { ok: false, reason: 'failed' }
  const existing = mine.data?.[0]?.wallet_address as string | undefined
  if (existing && existing !== address && !allowReplace) return { ok: false, reason: 'has_other_wallet', existing }

  const owner = await db.from('connected_wallets').select('user_id').eq('chain_type', 'solana').eq('wallet_address', address)
  if (owner.error) return { ok: false, reason: 'failed' }
  if ((owner.data ?? []).some((r) => r.user_id !== userId)) return { ok: false, reason: 'taken' }
  const alreadyRow = (owner.data ?? []).length > 0

  if (existing && existing !== address) {
    await db.from('wallet_proofs').delete().eq('user_id', userId).eq('chain_type', 'solana').eq('wallet_address', existing)
    const gone = await db.from('connected_wallets').delete().eq('user_id', userId).eq('wallet_provider', LW_WALLET_PROVIDER)
    if (gone.error) return { ok: false, reason: 'failed' }
  }

  const now = new Date().toISOString()
  let error = null
  if (alreadyRow) {
    // Linked before through Phantom or similar: it becomes the LightningWorks wallet.
    ({ error } = await db.from('connected_wallets').update({ wallet_provider: LW_WALLET_PROVIDER })
      .eq('user_id', userId).eq('chain_type', 'solana').eq('wallet_address', address))
  } else {
    ({ error } = await db.from('connected_wallets').insert({
      user_id: userId, chain_type: 'solana', wallet_provider: LW_WALLET_PROVIDER, wallet_address: address, connected_at: now,
    }))
  }
  if (!error) {
    ({ error } = await db.from('wallet_proofs').upsert({ user_id: userId, chain_type: 'solana', wallet_address: address, verified_at: now }))
  }
  if (error) {
    // The database's own uniqueness rules can still refuse a race.
    console.error('lw wallet save failed:', error.message)
    return { ok: false, reason: error.code === '23505' ? 'taken' : 'failed' }
  }
  return { ok: true, isNew: existing !== address }
}
