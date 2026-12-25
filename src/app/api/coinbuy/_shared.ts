/** Shared by the card-purchase routes: who is signed in, and how GoBanq errors become replies. */
import { createClient } from '@/lib/supabase/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { CoinBuyError } from '@/lib/coinbuy/client'

export async function signedInUser() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

export const serviceDb = () => createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

export function failure(e: unknown) {
  if (e instanceof CoinBuyError) {
    const status = e.code === 'not_configured' ? 503 : 400
    return NextResponse.json({ error: e.message, code: e.code, ...e.extra }, { status })
  }
  return NextResponse.json({ error: 'The card purchase service is not answering. Try again in a minute.' }, { status: 502 })
}
