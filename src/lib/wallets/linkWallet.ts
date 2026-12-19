/** Browser side of linking a wallet: get the server's message, have the wallet sign it, send it back. */
import type { ProvableChain } from './proof'

async function post<T>(path: string, body: object): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
  return data as T
}

export interface Challenge { message: string; at: number }

export const getChallenge = (chain: ProvableChain, address: string) => post<Challenge>('/api/wallet/challenge', { chain, address })

export const sendProof = (chain: ProvableChain, provider: string, address: string, challenge: Challenge, signature: string) =>
  post<{ linked: true; isNew: boolean }>('/api/wallet/link', { chain, provider, address, ...challenge, signature })

export async function linkWallet(chain: ProvableChain, provider: string, address: string, sign: (message: string) => Promise<string>) {
  const challenge = await getChallenge(chain, address)
  return sendProof(chain, provider, address, challenge, await sign(challenge.message))
}

export const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))
