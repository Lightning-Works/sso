'use client'

/**
 * /wallet/move — choose your game wallet, and move SOL or tokens into it from another of your
 * verified Solana wallets. Every move is approved and signed in the source wallet itself.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Transaction } from '@solana/web3.js'
import { PhantomWalletAdapter, SolflareWalletAdapter } from '@solana/wallet-adapter-wallets'
import { shortenAddress } from '@/lib/wallets/types'
import { GOBANQ_ASSETS, GOBANQ_ORIGIN, sendFromGobanq } from '@/lib/wallets/gobanq'

interface Token { mint: string; symbol: string; name: string; amount: number }
interface Wallet { chain: string; kind: string; address: string; game: boolean; sol?: number; tokens?: Token[]; error?: string }
interface Coin { mint: string | null; symbol: string; amount: number }

const NAMES: Record<string, string> = { phantom: 'Phantom', solflare: 'Solflare', gobanq_keys: 'GoBanq', lwb: 'LightningWorks Bot', metamask: 'MetaMask' }
const SIGNERS = new Set(['phantom', 'solflare', 'gobanq_keys'])

const label = (w: Wallet) => (
  <span className="lw-wallet-label">
    <span className="lw-wallet-name">{NAMES[w.kind] ?? 'Wallet'}</span>
    <span className="lw-wallet-addr">{shortenAddress(w.address)}</span>
  </span>
)
const SOL_FEE_RESERVE = 0.003
const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 6 })

async function signInBrowserWallet(kind: string, from: string, unsigned: string): Promise<string> {
  const adapter = kind === 'solflare' ? new SolflareWalletAdapter() : new PhantomWalletAdapter()
  if (adapter.readyState !== 'Installed' && adapter.readyState !== 'Loadable') throw new Error(`${NAMES[kind]} isn't installed in this browser.`)
  await adapter.connect()
  if (adapter.publicKey?.toBase58() !== from) {
    throw new Error(`Switch ${NAMES[kind]} to ${shortenAddress(from)} and try again.`)
  }
  const signed = await adapter.signTransaction(Transaction.from(fromBase64(unsigned)))
  return toBase64(signed.serialize())
}

async function post(url: string, body: object) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong.')
  return data
}

export default function MoveToGameWallet() {
  const [wallets, setWallets] = useState<Wallet[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [from, setFrom] = useState('')
  const [coin, setCoin] = useState<string | null | undefined>(undefined)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [txid, setTxid] = useState('')

  const load = useCallback(async (fresh = false) => {
    const res = await fetch(`/api/wallet/holdings${fresh ? '?fresh=1' : ''}`)
    if (res.status === 401) return void (window.location.href = '/login?next=/wallet/move')
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return setLoadError(data.error || 'Could not load your wallets.')
    setWallets((data.wallets as Wallet[]).filter((w) => w.chain === 'solana'))
  }, [])

  useEffect(() => { load() }, [load])

  const game = wallets?.find((w) => w.game)
  const sources = (wallets ?? []).filter((w) => !w.game && SIGNERS.has(w.kind) && !(w.kind === 'gobanq_keys' && !GOBANQ_ORIGIN))
  const source = sources.find((w) => w.address === from)

  const coins: Coin[] = useMemo(() => {
    if (!source) return []
    // Keep a little SOL back for the network fee and, for tokens, the game wallet's new coin account.
    const list: Coin[] = [{ mint: null, symbol: 'SOL', amount: Math.max(0, (source.sol ?? 0) - SOL_FEE_RESERVE) }, ...(source.tokens ?? []).map((t) => ({ mint: t.mint, symbol: t.symbol, amount: t.amount }))]
    return source.kind === 'gobanq_keys' ? list.filter((c) => GOBANQ_ASSETS[c.mint ?? 'sol']) : list
  }, [source])
  const chosen = coins.find((c) => c.mint === coin)

  async function chooseGame(address: string) {
    setError('')
    setBusy('game')
    try {
      await post('/api/wallet/game', { address })
      setWallets((ws) => ws?.map((w) => ({ ...w, game: w.address === address })) ?? null)
      if (from === address) setFrom('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function move() {
    if (!source || !game || coin === undefined) return
    setError('')
    setTxid('')
    setBusy('move')
    try {
      let id: string
      if (source.kind === 'gobanq_keys') {
        id = await sendFromGobanq({ mint: coin, to: game.address, amount })
      } else {
        const { tx } = await post('/api/wallet/move', { action: 'prepare', from: source.address, mint: coin, amount })
        const signed = await signInBrowserWallet(source.kind, source.address, tx)
        ;({ txid: id } = await post('/api/wallet/move', { action: 'send', from: source.address, signed }))
      }
      setTxid(id)
      setAmount('')
      load(true)
    } catch (e) {
      const msg = (e as Error).message
      if (msg !== 'cancelled' && !/reject|cancel/i.test(msg)) setError(msg)
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="lw-account-page">
      <div className="lw-move-page">
        <h1 className="lw-heading-xl">Game wallet</h1>

        {loadError && <p className="lw-error" role="alert">{loadError}</p>}
        {!wallets && !loadError && <p className="lw-move-note"><span className="lw-dots">Loading</span></p>}

        {wallets && wallets.length === 0 && (
          <div className="lw-section lw-form">
            <p className="lw-move-note">You don&apos;t have a verified Solana wallet yet.</p>
            <a className="lw-btn lw-btn-primary" href="/account">Connect a wallet</a>
          </div>
        )}

        {wallets && wallets.length > 0 && (
          <>
            <div className="lw-section">
              <h2 className="lw-section-title">Your game wallet</h2>
              <div role="radiogroup" aria-label="Game wallet" className="lw-choice-list">
                {wallets.map((w) => (
                  <button key={w.address} role="radio" aria-checked={w.game} className="lw-choice lw-choice-row" disabled={!!busy} onClick={() => !w.game && chooseGame(w.address)}>
                    {label(w)}
                    <span>{w.error ? 'Unavailable' : `${fmt(w.sol ?? 0)} SOL`}</span>
                  </button>
                ))}
              </div>
            </div>

            {game && sources.length > 0 && (
              <div className="lw-section lw-form">
                <h2 className="lw-section-title">Move to your game wallet</h2>

                <div role="radiogroup" aria-label="From" className="lw-choice-list">
                  {sources.map((w) => (
                    <button key={w.address} role="radio" aria-checked={w.address === from} className="lw-choice lw-choice-row" disabled={!!busy || !!w.error}
                      onClick={() => { setFrom(w.address); setCoin(undefined); setAmount('') }}>
                      {label(w)}
                      <span>{w.error ? 'Unavailable' : `${fmt(w.sol ?? 0)} SOL`}</span>
                    </button>
                  ))}
                </div>

                {source && (
                  <div role="radiogroup" aria-label="Coin" className="lw-choice-list">
                    {coins.map((c) => (
                      <button key={c.mint ?? 'sol'} role="radio" aria-checked={c.mint === coin} className="lw-choice lw-choice-row" disabled={!!busy || c.amount <= 0}
                        onClick={() => setCoin(c.mint)}>
                        <span>{c.symbol}</span>
                        <span>{fmt(c.amount)}</span>
                      </button>
                    ))}
                  </div>
                )}

                {chosen && (
                  <div className="lw-move-amount">
                    <input className="lw-input" inputMode="decimal" aria-label={`Amount of ${chosen.symbol}`} placeholder={`Amount of ${chosen.symbol}`}
                      value={amount} disabled={!!busy} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
                    <button className="lw-btn lw-btn-connect lw-move-max" disabled={!!busy} onClick={() => setAmount(String(chosen.amount))}>Max</button>
                  </div>
                )}

                {error && <p className="lw-error" role="alert">{error}</p>}
                {txid && (
                  <p className="lw-success">
                    Sent. <a href={`https://solscan.io/tx/${txid}`} target="_blank" rel="noopener">View on Solscan</a>
                  </p>
                )}

                <button className="lw-btn lw-btn-primary" disabled={!!busy || !chosen || !(Number(amount) > 0) || Number(amount) > (chosen?.amount ?? 0)} onClick={move}>
                  {busy === 'move' ? <span className="lw-dots">{`Approve it in ${source ? NAMES[source.kind] : 'your wallet'}`}</span> : 'Move'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
