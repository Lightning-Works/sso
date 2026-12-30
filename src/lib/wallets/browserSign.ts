'use client'

/** Browser helpers: have Phantom or Solflare sign a transaction the server built, and post JSON. */
import { Transaction } from '@solana/web3.js'
import { PhantomWalletAdapter, SolflareWalletAdapter } from '@solana/wallet-adapter-wallets'
import { shortenAddress } from './types'

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
export async function signInBrowserWallet(kind: string, name: string, from: string, unsigned: string): Promise<string> {
  const adapter = kind === 'solflare' ? new SolflareWalletAdapter() : new PhantomWalletAdapter()
  if (adapter.readyState !== 'Installed' && adapter.readyState !== 'Loadable') throw new Error(`${name} isn't installed in this browser.`)
  await adapter.connect()
  if (adapter.publicKey?.toBase58() !== from) {
    throw new Error(`Switch ${name} to ${shortenAddress(from)} and try again.`)
  }
  const signed = await adapter.signTransaction(Transaction.from(fromBase64(unsigned)))
  return toBase64(signed.serialize())
}

export async function post(url: string, body: object) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong.')
  return data
}

