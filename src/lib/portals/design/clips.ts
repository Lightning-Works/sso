/**
 * Paid animations. An order goes unpaid -> paid -> making -> ready (or failed, which can be tried again for free).
 * Each step is taken with a conditional update, so two page loads at once can't start or count anything twice.
 * Orders move forward whenever their owner's page asks, and one that is paid is never dropped. Server only.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { MirrorError } from '../mirror/errors'
import type { Animator } from './animator'
import { characterById, clipUrl } from './catalog'
import type { DiviPayment } from './payments'
import { orderAmount, showDivi } from './price'
import { PROMPT_MAX, type ClipView } from './types'

const FREE_PER_DAY = 40
const MAX_UNPAID = 10
const MAX_TRIES = 3
/** Started, but no job number was written: whoever started it must have stopped. */
const LOST_START_MS = 2 * 60 * 1000
/** The worker reports its own failures, so this only covers a job it forgot. Long, because jobs queue when it's busy. */
const LOST_JOB_MS = 3 * 60 * 60 * 1000
const WATCH_UNPAID_MS = 14 * 24 * 60 * 60 * 1000

interface ClipRow {
  id: string
  image: string
  prompt: string
  status: 'unpaid' | 'paid' | 'making' | 'ready' | 'failed'
  amount: number | null
  pay_to: string | null
  from_block: number | null
  job: string | null
  tries: number
  video: string | null
  created_at: string
  updated_at: string
}

export interface ClipDeps {
  db: SupabaseClient
  animator: Animator
  /** The DIVI address that gets paid. Null = free. */
  payTo: string | null
  price: () => Promise<number | null>
  height: () => Promise<number>
  payments: (address: string, fromBlock: number) => Promise<DiviPayment[]>
}

export const clipView = (r: ClipRow): ClipView => ({
  id: r.id,
  image: r.image,
  prompt: r.prompt,
  status: r.status === 'paid' ? 'making' : r.status,
  video: r.video && clipUrl(r.video),
  pay: r.status === 'unpaid' && r.amount && r.pay_to ? { divi: showDivi(Number(r.amount)), address: r.pay_to } : null,
})

function check<T>({ data, error }: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (error) throw new Error(`portal_clips: ${error.message}`)
  return data as NonNullable<T>
}

export async function orderClip(d: ClipDeps, userId: string, body: { image?: unknown; prompt?: unknown }): Promise<ClipView> {
  const image = typeof body.image === 'string' ? characterById(body.image)?.id : undefined
  if (!image) throw new MirrorError(400, 'Choose a character first.')
  const prompt = typeof body.prompt === 'string' ? body.prompt.replace(/\s+/g, ' ').trim() : ''
  if (prompt.length < 3) throw new MirrorError(400, 'Say what the character should do.')
  if (prompt.length > PROMPT_MAX) throw new MirrorError(400, `Keep it under ${PROMPT_MAX} characters.`)

  const day = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const recent = check(await d.db.from('portal_clips').select('status').eq('user_id', userId).gte('created_at', day))
  if (!d.payTo && recent.length >= FREE_PER_DAY) throw new MirrorError(429, "That's the most free animations for one day.")
  if (recent.filter((r) => r.status === 'unpaid').length >= MAX_UNPAID) throw new MirrorError(429, 'You have unpaid animations already. Pay for one of those first.')

  // Checked before any money moves.
  if (!(await d.animator.allowed(prompt))) throw new MirrorError(400, "That can't go in a Portal. Please describe something else.")

  if (!d.payTo) return create(d, { user_id: userId, image, prompt, status: 'paid' })
  const divi = await d.price()
  if (!divi) throw new MirrorError(503, "The DIVI price isn't available right now. Please try again soon.")
  const fromBlock = await d.height()
  return create(d, { user_id: userId, image, prompt, status: 'unpaid', pay_to: d.payTo, from_block: fromBlock }, divi)
}

async function create(d: ClipDeps, row: object, divi?: number): Promise<ClipView> {
  for (let i = 0; i < 8; i++) {
    const { data, error } = await d.db.from('portal_clips').insert(divi ? { ...row, amount: orderAmount(divi) } : row).select().single()
    if (error?.code === '23505') continue // someone else has that exact amount
    if (error) throw new Error(`portal_clips: ${error.message}`)
    return clipView(divi ? data : (await start(d, data)) ?? data)
  }
  throw new Error('portal_clips: no free amount')
}

/** Moves a row on only if it's still where we think it is. Null when another request got there first. */
async function move(d: ClipDeps, row: ClipRow, to: Partial<ClipRow> & { paid_tx?: string }): Promise<ClipRow | null> {
  const { data, error } = await d.db.from('portal_clips')
    .update({ ...to, updated_at: new Date().toISOString() })
    .eq('id', row.id).eq('status', row.status).eq('updated_at', row.updated_at)
    .select().maybeSingle()
  if (error?.code === '23505') return null
  if (error) throw new Error(`portal_clips: ${error.message}`)
  return data
}

async function start(d: ClipDeps, row: ClipRow): Promise<ClipRow | null> {
  const mine = await move(d, row, { status: 'making', job: null, tries: row.tries + 1 })
  if (!mine) return null
  try {
    return await move(d, mine, { job: await d.animator.start(mine.image, mine.prompt) })
  } catch (e) {
    console.error(`portal clip ${row.id} didn't start:`, (e as Error).message)
    return again(d, mine)
  }
}

const again = (d: ClipDeps, row: ClipRow) => move(d, row, { status: row.tries < MAX_TRIES ? 'paid' : 'failed', job: null })

async function advance(d: ClipDeps, row: ClipRow): Promise<ClipRow | null> {
  const quiet = Date.now() - Date.parse(row.updated_at)
  if (row.status === 'paid') return start(d, row)
  if (row.status !== 'making') return row
  if (!row.job) return quiet > LOST_START_MS ? again(d, row) : row
  const now = await d.animator.progress(row.job, row.image)
  if (now.state === 'making') return quiet > LOST_JOB_MS ? again(d, row) : row
  if (now.state === 'failed') {
    console.error(`portal clip ${row.id} failed:`, now.why)
    return again(d, row)
  }
  const path = `clips/${row.id}.mp4`
  const { error } = await d.db.storage.from('portal-art').upload(path, now.video, { contentType: 'video/mp4', cacheControl: '31536000', upsert: true })
  if (error) throw new Error(`clip not stored: ${error.message}`)
  return move(d, row, { status: 'ready', video: path })
}

/** Marks orders paid when their exact amount has reached the address they were given. */
async function settle(d: ClipDeps, rows: ClipRow[]): Promise<ClipRow[]> {
  const waiting = rows.filter((r) => r.status === 'unpaid' && r.pay_to && Date.now() - Date.parse(r.created_at) < WATCH_UNPAID_MS)
  const paid = new Map<string, ClipRow>()
  for (const address of new Set(waiting.map((r) => r.pay_to!))) {
    const mine = waiting.filter((r) => r.pay_to === address)
    const seen = await d.payments(address, Math.min(...mine.map((r) => r.from_block!)))
    for (const row of mine) {
      const payment = seen.find((p) => p.amount === Number(row.amount) && p.block > row.from_block!)
      const next = payment && await move(d, row, { status: 'paid', paid_tx: payment.tx })
      if (next) paid.set(row.id, next)
    }
  }
  return rows.map((r) => paid.get(r.id) ?? r)
}

/** All of a user's animations, oldest first, each moved on as far as it can go. */
export async function userClips(d: ClipDeps, userId: string): Promise<ClipView[]> {
  const read = async (): Promise<ClipRow[]> => check(await d.db.from('portal_clips').select().eq('user_id', userId).order('created_at').limit(1000))
  const rows = await read()
  if (!rows.some((r) => ['unpaid', 'paid', 'making'].includes(r.status))) return rows.map(clipView)
  const settled = await settle(d, rows).catch((e: Error) => {
    console.error('portal clip payments not checked:', e.message)
    return rows
  })
  await Promise.all(settled.map((r) => advance(d, r).catch((e: Error) => console.error(`portal clip ${r.id}:`, e.message))))
  return (await read()).map(clipView)
}

/** A failed one was already paid for, so another go is free. */
export async function retryClip(d: ClipDeps, userId: string, id: unknown): Promise<ClipView> {
  const row = await oneClip(d, userId, id)
  if (row.status !== 'failed') return clipView(row)
  const ready = await move(d, row, { status: 'paid', tries: 0 })
  return clipView((ready && await start(d, ready)) ?? row)
}

export async function oneClip(d: ClipDeps, userId: string, id: unknown): Promise<ClipRow> {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw new MirrorError(404, 'Not found')
  const { data, error } = await d.db.from('portal_clips').select().eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) throw new Error(`portal_clips: ${error.message}`)
  if (!data) throw new MirrorError(404, 'Not found')
  return data
}
