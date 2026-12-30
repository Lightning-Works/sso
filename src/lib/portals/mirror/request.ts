/** What the Portal Mirror endpoints share: who may use them, the live connections, and error replies. */
import { createClient as createServiceClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { proofSecret, signedInUser } from '@/lib/wallets/claimRequest'
import { trustedWallets } from '@/lib/wallets/trusted'
import { PORTAL_MIRROR_OPEN } from './destinations'
import { LATER, MirrorError } from './errors'
import { portalTier } from '../config'
import { permanentArt } from '../design/permanentArt'
import { finalPicks } from '../design/picks'
import { records } from './records'
import type { MirrorDeps, MirrorUser } from './service'
import { settledOwner } from './settledOwner'
import { vaultFor } from './vault'

export const mirrorDeps = (db: SupabaseClient): MirrorDeps => ({
  secret: proofSecret(),
  records: records(db),
  vault: vaultFor,
  owner: settledOwner,
  design: (userId, picks) => finalPicks(db, userId, picks),
  art: (vault, r) => permanentArt(db, vault.api, { chain: r.dest_chain, network: r.dest_network, tokenId: r.token_id, tier: portalTier(r.token_id), design: r.design! }),
  provenWallets: async (userId, chain) => (await trustedWallets(db, userId, chain)).map((w) => w.wallet_address),
})

export async function mirrorRoute(run: (ctx: { user: MirrorUser; db: SupabaseClient; deps: MirrorDeps }) => Promise<object>): Promise<NextResponse> {
  try {
    const user = await signedInUser()
    if (!user) throw new MirrorError(401, 'Sign in first')
    const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    if (!PORTAL_MIRROR_OPEN) {
      const { data } = await db.from('profiles').select('role').eq('id', user.id).single()
      if (data?.role !== 'superadmin') throw new MirrorError(404, 'Not found')
    }
    return NextResponse.json(await run({ user, db, deps: mirrorDeps(db) }))
  } catch (e) {
    if (e instanceof MirrorError) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error('portal mirror failed:', (e as Error).message)
    return NextResponse.json({ error: LATER }, { status: 503 })
  }
}
