/**
 * POST /api/app/gum   server-to-server: the LightningWorks Telegram bot shows someone their gum.
 *
 * Auth: header X-LW-App-Gum-Secret (LW_APP_GUM_SECRET_LWB). One secret per app, so each can be revoked alone.
 * It can only look, and give the one welcome gum on the test network. It can't move, forge or burn.
 *   { action: 'get', telegram_id }      -> { network, wallet, gums, waiting, more }
 *   { action: 'welcome', telegram_id }  -> the same, plus { welcomed: true the one time it's given }
 */
import { createHash, timingSafeEqual } from 'crypto'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { after, NextResponse } from 'next/server'
import { GUM_OPEN } from '@/lib/gum/config'
import { paintWanted } from '@/lib/gum/paint'
import { gumSeries } from '@/lib/gum/series'
import { botGum, welcomeGum } from '@/lib/gum/telegram'
import { userByTelegram } from '@/lib/wallets/lwWallet'

export const maxDuration = 60

const SECRETS = ['LW_APP_GUM_SECRET_LWB']
const hash = (s: string) => createHash('sha256').update(s).digest()
const allowed = (got: string) => !!got && SECRETS.map((name) => process.env[name]).some((s) => !!s && timingSafeEqual(hash(got), hash(s)))
const reply = (status: number, body: object) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

const hits = new Map<string, number[]>()
function tooMany(key: string): boolean {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000)
  recent.push(now)
  hits.set(key, recent)
  if (hits.size > 5000) hits.clear()
  return recent.length > 20
}

export async function POST(request: Request) {
  if (!allowed(request.headers.get('x-lw-app-gum-secret') ?? '')) return reply(401, { error: 'unauthorized' })
  const body = ((await request.json().catch(() => null)) ?? {}) as { action?: unknown; telegram_id?: unknown }
  const telegramId = String(body.telegram_id ?? '')
  if (!/^[1-9]\d{0,19}$/.test(telegramId)) return reply(400, { error: 'bad_telegram_id' })
  if (body.action !== 'get' && body.action !== 'welcome') return reply(400, { error: 'bad_action' })
  if (tooMany(telegramId)) return reply(429, { error: 'rate_limited' })
  const series = gumSeries()
  if (!series) return reply(503, { error: 'not_connected' })
  try {
    // While gum is closed to the public, bots may only use the test network.
    if (!GUM_OPEN && (await series.series()).network !== 'devnet') return reply(404, { error: 'not_open' })
    const db = createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
    // No free gum left today is no reason to hide the gum they have.
    const welcomed = body.action === 'welcome' && (await welcomeGum(series, telegramId).catch((e) => { console.error('welcome gum:', (e as Error).message); return false }))
    const gum = await botGum(series, telegramId, await userByTelegram(db, telegramId))
    if (gum.waiting || gum.gums.some((g) => g.status === 'minting')) after(() => paintWanted(series, 40_000).catch((e) => console.error('gum pictures:', (e as Error).message)))
    return reply(200, { ...gum, welcomed })
  } catch (e) {
    console.error('app gum failed:', (e as Error).message)
    return reply(503, { error: 'try_later' })
  }
}
