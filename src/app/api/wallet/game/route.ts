/**
 * GET  /api/wallet/game            — the signed-in person's game wallet address (or null).
 * POST /api/wallet/game { address } — choose it. Must be one of their proven Solana wallets.
 */
import { createClient } from '@/lib/supabase/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { gameWalletAddress, setGameWallet } from '@/lib/wallets/gameWallet'

function svc() {
  return createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

async function signedIn() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

export async function GET() {
  const user = await signedIn()
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  return NextResponse.json({ address: await gameWalletAddress(svc(), user.id) })
}

export async function POST(request: Request) {
  const user = await signedIn()
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  const { address } = ((await request.json().catch(() => ({}))) ?? {}) as { address?: unknown }
  if (typeof address !== 'string' || address.length > 64) return NextResponse.json({ error: 'bad_address' }, { status: 400 })
  const ok = await setGameWallet(svc(), user.id, address)
  if (!ok) return NextResponse.json({ error: 'Only a wallet you have verified can be your game wallet.' }, { status: 400 })
  return NextResponse.json({ address })
}
