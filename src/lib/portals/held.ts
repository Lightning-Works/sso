/** The one answer to "which Portals does this person have?": the Ethereum ones and every mirror. Server only. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { trustedWallets } from '@/lib/wallets/trusted'
import { mirroredPortalsOwnedBy } from './mirror/held'
import { portalsOwnedBy, type PortalRow } from './owners'

/** If one chain can't be read, what was found on the other still counts. Finding nothing then is an error, not a no. */
export async function portalsHeldBy(wallets: string[], contractId: number, options?: { test?: boolean }): Promise<PortalRow[]> {
  const read = await Promise.allSettled([portalsOwnedBy(wallets, contractId), mirroredPortalsOwnedBy(wallets, contractId, options)])
  const found = read.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  const failed = read.find((r) => r.status === 'rejected')
  if (failed) {
    if (found.length === 0) throw failed.reason
    console.error('some Portals not read:', (failed.reason as Error).message)
  }
  return found
}

/** Counts only wallets they've proven they control. */
export async function holdsPortal(db: SupabaseClient, userId: string): Promise<boolean> {
  const wallets = (await trustedWallets(db, userId)).filter((w) => w.chain_type === 'evm' || w.chain_type === 'solana')
  return (await portalsHeldBy(wallets.map((w) => w.wallet_address), 0)).length > 0
}
