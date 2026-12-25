/** GET /api/coinbuy/orders — the signed-in person's card purchases (receipts and live status). */
import { NextResponse } from 'next/server'
import { listOrders } from '@/lib/coinbuy/client'
import { failure, signedInUser } from '../_shared'

export async function GET() {
  const user = await signedInUser()
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 })
  try {
    return NextResponse.json(await listOrders(user.id))
  } catch (e) {
    return failure(e)
  }
}
