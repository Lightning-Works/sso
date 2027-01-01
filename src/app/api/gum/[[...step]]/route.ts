/**
 * Gus Gum for the gum page (lightningworks.io/gum, gusgum.com). Needs the sign-in token: Authorization: Bearer <token>.
 * GET  /api/gum                 -> { series, packs, items, wallets, starter }
 * GET  /api/gum/boost           -> { lwt, portal }
 * GET  /api/gum/forge?id=       -> how a forge is going
 * POST /api/gum/open            { grantId, wallet? }  (no wallet: their starter wallet)
 * POST /api/gum/keep            { numbers }
 * POST /api/gum/forge           { wallet, numbers } -> a transaction for the wallet to sign; null from the starter wallet, which GoBanq signs for
 * POST /api/gum/send            { number, to }  (from the starter wallet to their own)
 * POST /api/gum/submit          { forgeId, transaction }
 * POST /api/gum/test-packs      { packs, ref }  (test network, superadmins)
 */
import { after, NextResponse } from 'next/server'
import { paintWanted } from '@/lib/gum/paint'
import { corsHeaders, GumError, gumRoute, type GumContext } from '@/lib/gum/request'
import { boost, forge, keep, mine, open, send, startForge, submitForge, testPacks } from '@/lib/gum/steps'

export const maxDuration = 60

const POSTS: Record<string, (ctx: GumContext, body: Record<string, unknown>) => Promise<object>> = { open, keep, send, forge: startForge, submit: submitForge, 'test-packs': testPacks }
type Where = { params: Promise<{ step?: string[] }> }
const stepOf = async ({ params }: Where) => ((await params).step ?? []).join('/')

/** Pictures are drawn as soon as someone needs them, after the reply has gone out. */
const drawLater = (ctx: GumContext) => after(() => paintWanted(ctx.series, 40_000).catch((e) => console.error('gum pictures:', (e as Error).message)))

export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request) })
}

export async function GET(request: Request, where: Where) {
  const step = await stepOf(where)
  return gumRoute(request, async (ctx) => {
    if (step === 'boost') return boost(ctx)
    if (step === 'forge') return forge(ctx, new URL(request.url).searchParams.get('id'))
    if (step) throw new GumError(404, 'Not found')
    const [series, own] = await Promise.all([ctx.series.series(), mine(ctx)])
    if (own.items.some((i) => i.status === 'minting')) drawLater(ctx)
    return { series, ...own }
  })
}

export async function POST(request: Request, where: Where) {
  const step = await stepOf(where)
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
  return gumRoute(request, async (ctx) => {
    if (!Object.hasOwn(POSTS, step)) throw new GumError(404, 'Not found')
    const out = await POSTS[step](ctx, body)
    if (step === 'keep') drawLater(ctx)
    return out
  })
}
