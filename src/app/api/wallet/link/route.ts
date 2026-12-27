/** POST { chain, provider, address, message, at, signature }. Links a wallet once its signature checks out. */
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { claimIsOurs, isProvable, isSigned, proofKey, tidyAddress } from '@/lib/wallets/proof'
import { proofSecret, signedInUser } from '@/lib/wallets/claimRequest'
import { LW_WALLET_PROVIDER, REPLACE_SIGNIN_MS, saveLwWallet } from '@/lib/wallets/lwWallet'

const PROVIDERS = { solana: ['phantom', 'solflare', 'gobanq'], evm: ['metamask'], divi: ['divi'] }

export async function POST(request: Request) {
  const user = await signedInUser()
  if (!user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })

  const body = await request.json().catch(() => null)
  const chain = body?.chain
  const address = isProvable(chain) ? tidyAddress(chain, body.address) : null
  const { provider, message, signature, at } = body ?? {}
  if (!isProvable(chain) || !address || !PROVIDERS[chain].includes(provider) || typeof message !== 'string' || typeof signature !== 'string' || signature.length > 4000) {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 })
  }
  if (!claimIsOurs({ userId: user.id, account: user.account, chain, address, at }, message, proofSecret())) {
    return NextResponse.json({ error: 'That took too long. Please try again.' }, { status: 400 })
  }
  if (!(await isSigned(chain, address, message, signature))) {
    return NextResponse.json({ error: "The signature didn't match this wallet" }, { status: 400 })
  }

  const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

  // The one LightningWorks wallet: one per account, one account per address, replacing needs a fresh sign-in.
  if (chain === 'solana' && provider === LW_WALLET_PROVIDER) {
    const { data: found } = await db.auth.admin.getUserById(user.id)
    const signedInAt = Date.parse(found?.user?.last_sign_in_at || '')
    const fresh = Number.isFinite(signedInAt) && Date.now() - signedInAt < REPLACE_SIGNIN_MS
    const saved = await saveLwWallet(db, user.id, address, fresh)
    if (saved.ok) return NextResponse.json({ linked: true, isNew: saved.isNew })
    if (saved.reason === 'has_other_wallet') {
      return NextResponse.json({ error: 'You already have a LightningWorks wallet. Sign out and back in to replace it.' }, { status: 409 })
    }
    if (saved.reason === 'taken') return NextResponse.json({ error: 'That wallet belongs to another account.' }, { status: 409 })
    return NextResponse.json({ error: "Couldn't save the wallet. Please try again." }, { status: 500 })
  }
  const linked = await db.from('connected_wallets').select('chain_type, wallet_address').eq('user_id', user.id)
  let error = linked.error
  // The same EVM address may already be saved with different capitals.
  const known = (linked.data ?? []).some((w) => proofKey(w.chain_type, w.wallet_address) === proofKey(chain, address))
  if (!error && !known) {
    ({ error } = await db.from('connected_wallets').insert({
      user_id: user.id, chain_type: chain, wallet_provider: provider, wallet_address: address, connected_at: new Date().toISOString(),
    }))
  }
  if (!error) {
    ({ error } = await db.from('wallet_proofs').upsert({
      user_id: user.id, chain_type: chain, wallet_address: chain === 'evm' ? address.toLowerCase() : address, verified_at: new Date().toISOString(),
    }))
  }
  if (error) {
    console.error('wallet link failed:', error.message)
    return NextResponse.json({ error: "Couldn't save the wallet. Please try again." }, { status: 500 })
  }
  return NextResponse.json({ linked: true, isNew: !known })
}
