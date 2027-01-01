/** What a signed-in person can do with gum. Each step checks that the wallet is proven to be theirs. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { SOLANA_RPC } from '@/lib/blockchain/rpc'
import { holdsPortal } from '@/lib/portals/held'
import { trustedWallets } from '@/lib/wallets/trusted'
import { LWT_MINT } from './config'
import { lowestHeld, rpcAt } from './lwtLow'
import { GumError, type GumContext } from './request'
import type { Gum, Holdings } from './series'

const MAX_PAGES = 20
const FRESH_MS = 5 * 60_000
const held = new Map<string, { at: number; wallets: string; holdings: Promise<Holdings> }>()

const starters = new Map<string, string>()
/** Everyone has one, so a first gum needs no wallet app and no SOL. It's kept out of connected_wallets: it can't send coins, so nothing else may be paid into it. */
async function starterOf(ctx: GumContext): Promise<string> {
  const known = starters.get(ctx.userId)
  if (known) return known
  const address = await ctx.series.starterWallet(ctx.userId)
  if (starters.size > 5000) starters.clear()
  starters.set(ctx.userId, address)
  return address
}

const provenSolana = async (db: SupabaseClient, userId: string) => (await trustedWallets(db, userId, 'solana')).map((w) => w.wallet_address)

/** What counts for the forge boost: the 7-day low over all their proven wallets, and one Portal. Kept for 5 minutes. */
function holdingsOf(ctx: GumContext, wallets: string[]): Promise<Holdings> {
  const key = [...wallets].sort().join()
  const known = held.get(ctx.userId)
  if (known && known.wallets === key && Date.now() - known.at < FRESH_MS) return known.holdings
  const holdings = (async () => {
    const [lwt, portal] = await Promise.all([wallets.length ? lowestHeld(rpcAt(SOLANA_RPC), wallets, LWT_MINT) : 0, holdsPortal(ctx.db, ctx.userId)])
    return { lwt, portal }
  })()
  if (held.size > 5000) held.clear()
  held.set(ctx.userId, { at: Date.now(), wallets: key, holdings })
  holdings.catch(() => held.delete(ctx.userId))
  return holdings
}

/** One of their own proven wallets, or their starter wallet when they name none. */
async function ownWallet(ctx: GumContext, wallet: unknown): Promise<string> {
  const starter = await starterOf(ctx)
  if (wallet === undefined || wallet === null || wallet === starter) return starter
  if (typeof wallet !== 'string' || !(await provenSolana(ctx.db, ctx.userId)).includes(wallet)) throw new GumError(403, 'Link that Solana wallet to your account first')
  return wallet
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !/^[\w-]{4,80}$/.test(v)) throw new GumError(400, 'Something was missing from that request')
  return v
}

/** Packs to open, gums to decide on, and everything their wallets hold. */
export async function mine(ctx: GumContext) {
  const [starter, own] = await Promise.all([starterOf(ctx), provenSolana(ctx.db, ctx.userId)])
  const wallets = [starter, ...own]
  const [person, ...perWallet] = await Promise.all([ctx.series.person(ctx.userId), ...wallets.map(async (wallet) => {
    const items: (Gum & { wallet: string })[] = []
    for (let page = 1; page <= MAX_PAGES; page++) {
      const got = await ctx.series.wallet(wallet, page)
      items.push(...got.items.map((i) => ({ ...i, wallet })))
      if (!got.more) break
    }
    return items
  })])
  // A mint that has just landed can be in both lists for a moment.
  const live = perWallet.flat()
  const there = new Set(live.map((i) => i.number))
  return { packs: person.packs.filter((p) => p.status === 'held' || p.status === 'opening'), items: [...person.items.filter((i) => !there.has(i.number)), ...live], wallets, starter }
}

export const boost = async (ctx: GumContext) => holdingsOf(ctx, await provenSolana(ctx.db, ctx.userId))

export async function open(ctx: GumContext, b: Record<string, unknown>) {
  return ctx.series.open(ctx.userId, id(b.grantId), await ownWallet(ctx, b.wallet))
}

export async function keep(ctx: GumContext, b: Record<string, unknown>) {
  const numbers = b.numbers
  if (!Array.isArray(numbers) || !numbers.length || numbers.length > 100 || !numbers.every(Number.isInteger)) throw new GumError(400, 'Pick the gums to keep')
  return ctx.series.keep(ctx.userId, numbers)
}

/** From the starter wallet to one of their own proven wallets, never to an address someone typed. */
export async function send(ctx: GumContext, b: Record<string, unknown>) {
  if (!Number.isInteger(b.number)) throw new GumError(400, 'Pick a gum')
  const [wallet, to] = await Promise.all([starterOf(ctx), b.to ? ownWallet(ctx, b.to) : ''])
  if (!to || to === wallet) throw new GumError(400, 'Link the wallet it should go to first')
  return ctx.series.send({ personId: ctx.userId, wallet, number: b.number as number, to })
}

/** The boost is worked out here, never taken from the browser. With a starter wallet the forge starts at once; otherwise the wallet signs. */
export async function startForge(ctx: GumContext, b: Record<string, unknown>) {
  const n = b.numbers
  if (!Array.isArray(n) || n.length !== 2 || !n.every(Number.isInteger)) throw new GumError(400, 'Pick two gums')
  const wallet = await ownWallet(ctx, b.wallet)
  return ctx.series.startForge({ personId: ctx.userId, wallet, numbers: [n[0], n[1]], holdings: await boost(ctx) })
}

export async function submitForge(ctx: GumContext, b: Record<string, unknown>) {
  if (typeof b.transaction !== 'string' || b.transaction.length > 2000) throw new GumError(400, 'The signed transaction was missing')
  return ctx.series.submitForge(ctx.userId, id(b.forgeId), b.transaction)
}

export const forge = (ctx: GumContext, forgeId: unknown) => ctx.series.forge(ctx.userId, id(forgeId))

/** Free packs for trying it out. Test network and superadmins only. */
export async function testPacks(ctx: GumContext, b: Record<string, unknown>) {
  if (!ctx.superadmin || (await ctx.series.series()).network !== 'devnet') throw new GumError(404, 'Not found')
  const packs = b.packs
  if (!Number.isInteger(packs) || (packs as number) < 1 || (packs as number) > 10) throw new GumError(400, '1 to 10 packs')
  return ctx.series.give({ personId: ctx.userId, packs: packs as number, ref: `test-${id(b.ref)}`, reason: 'test pack' })
}
