/**
 * Finds payments on the Divi chain itself, so any Divi wallet works and nobody's word is taken for it. Server only.
 * A payment shows up once it's in a block, about a minute after it's sent.
 */
import { DIVI_RPC } from '@/lib/wallets/divi'

export interface DiviPayment { tx: string; amount: number; block: number }

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(DIVI_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '1.0', id: 'portal-clips', method, params }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`Divi ${method}: HTTP ${res.status}`)
  const body = await res.json() as { result: T; error: { message?: string } | null }
  if (body.error) throw new Error(`Divi ${method}: ${body.error.message}`)
  return body.result
}

export const diviHeight = (): Promise<number> => rpc<number>('getblockcount', [])

/** Everything the address received after `fromBlock`. */
export async function paymentsTo(address: string, fromBlock: number): Promise<DiviPayment[]> {
  const deltas = await rpc<{ satoshis: number; txid: string; height: number }[]>('getaddressdeltas', [{ addresses: [address] }])
  return deltas.filter((d) => d.satoshis > 0 && d.height > fromBlock).map((d) => ({ tx: d.txid, amount: d.satoshis, block: d.height }))
}
