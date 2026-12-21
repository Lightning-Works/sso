/**
 * POST /api/app/avatar   — server-to-server, avatar-only app credential (Geoff 2026-Dec-21: a picture uploaded in the
 * Stone Spheres game "changes my LightningWorks image that may be used across various games or apps").
 *
 * Body (JSON): { user, url, pan_x?, pan_y?, zoom? }
 *   user  = the SSO user id (profiles.id) the app learned from /api/verify when that player signed in.
 *   url   = where the new picture is; it must be in one of SOURCES below (the app's own public picture storage),
 *           so this route never fetches arbitrary addresses. At most 5 MB, the same limit as the account page.
 *   pan_x / pan_y / zoom = framing in the account page's units (UserImageCircle: 0-1 centre, 1-4 zoom).
 * Does what the account page's Save does: removes the user's old files in user_avatars/<id>/, uploads
 * <id>/avatar.<ext> (webp, jpg, png, gif or mp4), points profiles.avatar_url at it with the framing, and writes an
 * audit row. Answers { ok: true } or { error }.
 * Auth: header X-LW-Avatar-Secret === LW_AVATAR_SECRET. A DEDICATED credential, like LW_HOLDINGS_SECRET (least
 * privilege: a leak can only change pictures, and only to files already in SOURCES). Revoke by changing the env value.
 */
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { logProfile } from '@/lib/audit/logger'

// Picture storage of apps allowed to set a user's picture (Stone Spheres: Pizote Press Supabase, bucket sg-avatars).
const SOURCES = ['https://plifywbfshrcipjpmpba.supabase.co/storage/v1/object/public/sg-avatars/own/']
const MAX = 5 * 1024 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TYPES: Record<string, string> = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', mp4: 'video/mp4' }

function svc() {
  return createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

// Constant-time comparison — never leak secret length/prefix via early-exit timing.
function constEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

// What the file is, from its first bytes (a .mov is stored as .mp4: the account page plays .mp4 as video).
function kind(b: Uint8Array): string | null {
  const tag = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n))
  if (b.length < 16) return null
  if (tag(0, 4) === 'RIFF' && tag(8, 4) === 'WEBP') return 'webp'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (tag(0, 4) === 'GIF8') return 'gif'
  if (b[0] === 0x89 && tag(1, 3) === 'PNG') return 'png'
  if (['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(tag(4, 4))) return 'mp4'
  return null
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)

export async function POST(request: Request) {
  const expected = process.env.LW_AVATAR_SECRET || ''
  const got = request.headers.get('x-lw-avatar-secret') || ''
  if (!expected || !got || !constEq(got, expected)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  }

  const body = await request.json().catch(() => ({})) as { user?: string; url?: string; pan_x?: number; pan_y?: number; zoom?: number }
  const user = (body.user || '').trim()
  const url = (body.url || '').trim()
  if (!UUID.test(user)) return NextResponse.json({ error: 'user required' }, { status: 400 })
  if (!SOURCES.some((s) => url.startsWith(s)) || url.length > 400 || /\.\.|[\s\\]/.test(url)) {
    return NextResponse.json({ error: 'url not allowed' }, { status: 400 })
  }

  const db = svc()
  const { data: profile } = await db.from('profiles').select('id, username').eq('id', user).maybeSingle()
  if (!profile) return NextResponse.json({ error: 'user not found' }, { status: 404 })

  const res = await fetch(url, { redirect: 'error' }).catch(() => null)
  if (!res || !res.ok) return NextResponse.json({ error: 'could not fetch picture' }, { status: 400 })
  if (+(res.headers.get('content-length') || 0) > MAX) return NextResponse.json({ error: 'too big' }, { status: 413 })
  const file = new Uint8Array(await res.arrayBuffer())
  if (file.length > MAX) return NextResponse.json({ error: 'too big' }, { status: 413 })
  const ext = kind(file)
  if (!ext) return NextResponse.json({ error: 'not a picture' }, { status: 400 })

  // Same as the account page: one file a user, the old ones removed first.
  const { data: old } = await db.storage.from('user_avatars').list(user)
  if (old && old.length) await db.storage.from('user_avatars').remove(old.map((f) => `${user}/${f.name}`))
  const path = `${user}/avatar.${ext}`
  const { error: upErr } = await db.storage.from('user_avatars').upload(path, file, { upsert: true, contentType: TYPES[ext] })
  if (upErr) return NextResponse.json({ error: 'upload failed' }, { status: 500 })

  const { error: pErr } = await db.from('profiles').update({
    avatar_url: path,
    avatar_pan_x: num(body.pan_x, 0, 1, 0.5),
    avatar_pan_y: num(body.pan_y, 0, 1, 0.5),
    avatar_zoom: num(body.zoom, 1, 4, 1),
  }).eq('id', user)
  if (pErr) return NextResponse.json({ error: 'profile update failed' }, { status: 500 })

  await logProfile(db, 'profile.avatar.upload', {
    user_id: user,
    username: profile.username || undefined,
    description: 'New avatar set by an app (Stone Spheres picture upload)',
    metadata: { file_ext: ext, source: url.split('?')[0] },
  })
  return NextResponse.json({ ok: true })
}
