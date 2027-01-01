/**
 * The least $LWT a set of wallets held together at any moment of the last 7 days, read from the chain's own
 * history, so nothing has to be recorded in advance and buying just before a forge earns nothing. Server only.
 */
const WEEK_S = 7 * 24 * 3600
/** A wallet busier than this in a week can't be checked quickly, and gets no boost. */
const MAX_TXS = 400
const PARALLEL = 8

export interface Change { signature: string; slot: number; amount: bigint }

/** Walks back from what's held now, undoing each change. Moves between the person's own wallets cancel out. */
export function lowest(now: bigint, changes: Change[]): bigint {
  const perTx = new Map<string, Change>()
  for (const c of changes) {
    const known = perTx.get(c.signature)
    if (known) known.amount += c.amount
    else perTx.set(c.signature, { ...c })
  }
  let held = now
  let low = now
  for (const c of [...perTx.values()].sort((a, b) => b.slot - a.slot)) {
    held -= c.amount
    if (held < low) low = held
  }
  return low < BigInt(0) ? BigInt(0) : low
}

export type Rpc = <T>(method: string, params: unknown[]) => Promise<T>

export const rpcAt = (url: string): Rpc => async <T>(method: string, params: unknown[]) => {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  const body = (await res.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null
  if (!res.ok || !body || body.error || body.result === undefined) throw new Error(`Solana ${method}: ${body?.error?.message ?? `HTTP ${res.status}`}`)
  return body.result
}

interface TokenAccount { pubkey: string; account: { data: { parsed: { info: { tokenAmount: { amount: string; decimals: number } } } } } }
interface TokenBalance { owner?: string; mint: string; uiTokenAmount: { amount: string } }
interface Tx { slot: number; meta: { err: unknown; preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[] } | null }

/** In whole tokens, rounded down. Throws when the chain can't be read: that must never look like "holds none". */
export async function lowestHeld(rpc: Rpc, wallets: string[], mint: string, nowS = Math.floor(Date.now() / 1000)): Promise<number> {
  const accounts = (await Promise.all(wallets.map((w) =>
    rpc<{ value: TokenAccount[] }>('getTokenAccountsByOwner', [w, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }])))).flatMap((r) => r.value)
  const amount = (a: TokenAccount) => a.account.data.parsed.info.tokenAmount
  const now = accounts.reduce((sum, a) => sum + BigInt(amount(a).amount), BigInt(0))
  if (now === BigInt(0)) return 0
  const unit = BigInt(10) ** BigInt(amount(accounts[0]).decimals)

  const recent = new Set<string>()
  for (const a of accounts) {
    const page = await rpc<{ signature: string; blockTime: number | null; err: unknown }[]>('getSignaturesForAddress', [a.pubkey, { limit: MAX_TXS + 1, commitment: 'confirmed' }])
    for (const s of page) if (!s.err && (s.blockTime ?? nowS) >= nowS - WEEK_S) recent.add(s.signature)
  }
  if (recent.size > MAX_TXS) return 0

  const mine = new Set(wallets)
  const queue = [...recent]
  const changes: Change[] = []
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let signature = queue.pop(); signature; signature = queue.pop()) {
      const tx = await rpc<Tx | null>('getTransaction', [signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }])
      if (!tx?.meta) throw new Error('a recent $LWT transaction could not be read')
      const sum = (list?: TokenBalance[]) => (list ?? []).filter((b) => b.mint === mint && b.owner && mine.has(b.owner)).reduce((t, b) => t + BigInt(b.uiTokenAmount.amount), BigInt(0))
      changes.push({ signature, slot: tx.slot, amount: sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances) })
    }
  }))
  return Number(lowest(now, changes) / unit)
}
