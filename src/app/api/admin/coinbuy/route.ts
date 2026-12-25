/**
 * POST /api/admin/coinbuy { action, ...fields } — the Crypto Coins admin panel.
 * Admin or superadmin only. GoBanq checks the admin's own sign-in token and role again on its side.
 */
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { verifyAdmin } from '@/lib/auth/verifyAdmin'
import { adminAction } from '@/lib/coinbuy/client'
import { failure } from '../../coinbuy/_shared'

const ACTIONS = new Set(['state', 'checkMint', 'addCoin', 'updateCoin', 'settings', 'orders', 'retry'])

export async function POST(request: Request) {
  const admin = await verifyAdmin(request)
  if (!admin) return NextResponse.json({ error: 'Admins only' }, { status: 403 })
  const { action, ...fields } = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
  if (typeof action !== 'string' || !ACTIONS.has(action)) return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  const { data: { session } } = await (await createClient()).auth.getSession()
  if (!session?.access_token) return NextResponse.json({ error: 'Sign in again' }, { status: 401 })
  try {
    return NextResponse.json(await adminAction(action, session.access_token, fields))
  } catch (e) {
    return failure(e)
  }
}
