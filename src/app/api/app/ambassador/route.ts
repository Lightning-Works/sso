/**
 * POST /api/app/ambassador — server-to-server, for an app's Ambassador tab (docs/ambassador-migration.sql).
 * Body (JSON), one of:
 *   { action: 'summary', user }        -> { link, code, custom, direct, team, clicks, rank, levels: [{level, n}],
 *                                          recent: [{name, level, at, team}], by }   (makes their code on first ask)
 *   { action: 'board', limit? }        -> { board: [{ user, name, avatar, direct, team }] }   (top 100 by team size)
 *   { action: 'set_code', user, code } -> { ok: true, link } or { error: 'bad' | 'taken' }
 *   user = the SSO user id the app learned from /api/verify when that player signed in.
 * Auth: header X-LW-Ambassador-Secret === LW_AMBASSADOR_SECRET, a dedicated credential (a leak can read referral
 * counts and rename someone's link, nothing else). Revoke by changing the env value.
 */
import { NextResponse } from 'next/server'
import { CODE_RE, rpc } from '@/lib/ambassador/attach'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LINK = 'https://lw.cr/'

function constEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

// lw.cr's own short links live in its own database; a name it already uses would never reach /r/. It answers
// with a redirect: to here (/r/<code>) or lightningworks.io means free, anywhere else means one of its links.
async function freeOnLwCr(code: string): Promise<boolean> {
  try {
    const r = await fetch(LINK + encodeURIComponent(code), { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(4000) })
    const to = r.headers.get('location') || ''
    return !to || to.startsWith('https://sso.lightningworks.io/r/') || /^https:\/\/(www\.)?lightningworks\.io\/?$/.test(to)
  } catch { return true }   // lw.cr down: don't block the rename
}

export async function POST(request: Request) {
  const expected = process.env.LW_AMBASSADOR_SECRET || ''
  const got = request.headers.get('x-lw-ambassador-secret') || ''
  if (!expected || !got || !constEq(got, expected)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => ({})) as { action?: string; user?: string; code?: string; limit?: number }
  const user = (body.user || '').trim()

  if (body.action === 'board') {
    const board = await rpc<unknown[]>('amb_board', { p_limit: Math.min(500, Math.max(1, Number(body.limit) || 100)) })
    return NextResponse.json({ board: board || [] })
  }
  if (!UUID.test(user)) return NextResponse.json({ error: 'bad_user' }, { status: 400 })

  if (body.action === 'summary') {
    const s = await rpc<Record<string, unknown>>('amb_summary', { p_user: user })
    if (!s) return NextResponse.json({ error: 'no_user' }, { status: 404 })
    return NextResponse.json({ link: LINK + s.code, ...s })
  }
  if (body.action === 'set_code') {
    const code = (body.code || '').trim().toLowerCase()
    if (!CODE_RE.test(code)) return NextResponse.json({ error: 'bad' })
    if (!(await freeOnLwCr(code))) return NextResponse.json({ error: 'taken' })
    const r = await rpc<string>('amb_set_code', { p_user: user, p_code: code })
    return r === 'ok' ? NextResponse.json({ ok: true, link: LINK + code }) : NextResponse.json({ error: r || 'failed' })
  }
  return NextResponse.json({ error: 'bad_action' }, { status: 400 })
}
