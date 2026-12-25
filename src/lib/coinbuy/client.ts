/**
 * Card purchases of Solana coins. GoBanq/DiviGo does all the money work (provider keys, webhooks,
 * arrival checks, swaps, delivery, limits, fee); LW-SSO only shows pages and passes PROVEN
 * destinations. Contract: /Users/geoffreymccabe/divigo-v2/docs/CARD_BUY.md. Server-only.
 *
 * Switched off until CARD_BUY_URL and CARD_BUY_APP_SECRET are set.
 */
const BASE = (process.env.CARD_BUY_URL || '').replace(/\/+$/, '')
const SECRET = process.env.CARD_BUY_APP_SECRET || ''
const TIMEOUT_MS = 15_000

export const coinBuyConfigured = () => !!BASE && !!SECRET

export class CoinBuyError extends Error {
  constructor(public code: string, message: string, public extra: Record<string, unknown> = {}) {
    super(message)
  }
}

async function call<T>(path: string, init: { method?: string; body?: object; admin?: boolean } = {}): Promise<T> {
  if (!coinBuyConfigured()) throw new CoinBuyError('not_configured', 'Card purchases are not switched on yet.')
  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(init.admin ? {} : { 'x-card-buy-key': SECRET }) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data?.ok === false) {
    const { code = 'failed', error = 'The card purchase service had a problem.', ...extra } = data ?? {}
    throw new CoinBuyError(String(code), String(error), extra)
  }
  return data as T
}

export interface Coin { key: string; symbol: string; name: string; mint: string; decimals: number; logo: string | null; minUsd: number; maxUsd: number; direct: string[] }
export interface Order {
  orderId: string; status: string; coin: string; symbol: string; usdAmount: number; destination: string; walletKind: string
  provider: string; mode: string; feePct: number; delivered: number | null; fee: number | null; solReturned: number | null
  tx: { payment?: string; swap?: string; delivery?: string }; waiting?: string | null; createdAt: string; updatedAt: string
}
export interface Panel { provider: string; env: string; widgetUrl: string; params: Record<string, unknown>; url: string }

export const listCoins = () => call<{ paused: boolean; coins: Coin[] }>('/card-buy/coins')

export const createOrder = (p: { lwUserId: string; coin: string; usdAmount: number; destination: string; walletKind: string; provider?: string }) =>
  call<{ order: Order; panel: Panel }>('/card-buy/order', { method: 'POST', body: p })

export const listOrders = (lwUserId: string) =>
  call<{ orders: Order[] }>(`/card-buy/orders?lwUserId=${encodeURIComponent(lwUserId)}`)

/** Admin actions are checked by DiviGo itself: it verifies the admin's own LW-SSO sign-in token and role. */
export const adminAction = (action: string, ssoToken: string, body: object = {}) =>
  call<Record<string, unknown>>(`/panel-api/card-buy/${encodeURIComponent(action)}`, { method: 'POST', body: { ...body, ssoToken }, admin: true })

/** Our wallet_provider names -> DiviGo's walletKind names. */
export const WALLET_KIND: Record<string, string> = { gobanq: 'gobanq-keys', phantom: 'phantom', solflare: 'solflare', metamask: 'metamask', lwb: 'lwb' }
