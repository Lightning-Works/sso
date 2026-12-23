/**
 * GET /r/<code> — an ambassador's link (Geoff 2026-Dec-22: "https://lw.cr/[random number or their username] and then
 * that registers someone as their client"). lw.cr sends every code it doesn't know itself here.
 * A real code: counted, remembered in a cookie for 30 days (lib/ambassador/attach.ts), and the visitor goes to sign up
 * (or to their account if they're already signed in; an existing account doesn't become anyone's client).
 * Not a code: to lightningworks.io, which is what lw.cr did with unknown codes before.
 */
import { NextResponse } from 'next/server'
import { CODE_RE, REF_COOKIE, REF_DAYS, rpc } from '@/lib/ambassador/attach'

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const code = decodeURIComponent((await params).code || '').trim().toLowerCase()
  const owner = CODE_RE.test(code) ? await rpc<string>('amb_open', { p_code: code }) : null
  if (!owner) return NextResponse.redirect('https://lightningworks.io', 302)
  const res = NextResponse.redirect(new URL('/signup', request.url), 302)
  res.cookies.set(REF_COOKIE, code, { maxAge: REF_DAYS * 86400, httpOnly: true, secure: true, sameSite: 'lax', path: '/' })
  return res
}
