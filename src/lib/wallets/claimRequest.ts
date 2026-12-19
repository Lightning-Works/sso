/** What the two wallet-proof endpoints share: who is asking, and the server's secret. */
import { createHmac } from 'crypto'
import { createClient } from '@/lib/supabase/server'

/** A key of its own, derived from one the server already has, so there's no new setting to add. */
export function proofSecret(): string {
  const root = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!root) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set')
  return createHmac('sha256', root).update('lw-wallet-proof-key-v1').digest('hex')
}

export async function signedInUser(): Promise<{ id: string; account: string } | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user ? { id: user.id, account: user.email || user.phone || user.id } : null
}
