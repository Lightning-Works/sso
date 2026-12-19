/** POST { chain, address } -> { message, at }. The message the wallet must sign to be linked. */
import { NextResponse } from 'next/server'
import { claimMessage, isProvable, tidyAddress } from '@/lib/wallets/proof'
import { proofSecret, signedInUser } from '@/lib/wallets/claimRequest'

export async function POST(request: Request) {
  const user = await signedInUser()
  if (!user) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })

  const body = await request.json().catch(() => null)
  const chain = body?.chain
  const address = isProvable(chain) ? tidyAddress(chain, body.address) : null
  if (!isProvable(chain) || !address) return NextResponse.json({ error: "That wallet address isn't valid" }, { status: 400 })

  const at = Date.now()
  return NextResponse.json({ at, message: claimMessage({ userId: user.id, account: user.account, chain, address, at }, proofSecret()) })
}
