'use client'

/**
 * /wallet/deposit?app=sphere-hunter&coin=lwt&amount=N[&player=<game player id>] — send a coin from one of your verified
 * wallets into a game's pool (e.g. $LWT for Sphere Hunter Mana). The game opens this in a new tab;
 * once sent, the tab tells the game (allowed origins only) and the game's server credits it after
 * the network finalizes it. Approved and signed in the person's own wallet.
 */
import { useCallback, useEffect, useState } from 'react'
import { shortenAddress } from '@/lib/wallets/types'
import { depositTarget, type DepositApp, type DepositCoin } from '@/lib/wallets/depositApps'
import { post, signInBrowserWallet } from '@/lib/wallets/browserSign'
import { GOBANQ_ORIGIN, sendFromGobanqAfter } from '@/lib/wallets/gobanq'

interface Token { mint: string; amount: number }
interface Wallet { chain: string; kind: string; address: string; tokens?: Token[]; error?: string }

const NAMES: Record<string, string> = { phantom: 'Phantom', solflare: 'Solflare', ...(GOBANQ_ORIGIN ? { gobanq_keys: 'GoBanq' } : {}) }
const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 6 })

export default function Deposit() {
  const [player, setPlayer] = useState<string | null>(null)
  const [target, setTarget] = useState<{ key: string; coinKey: string; app: DepositApp; coin: DepositCoin } | null | undefined>(undefined)
  const [amount, setAmount] = useState('')
  const [wallets, setWallets] = useState<Wallet[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [from, setFrom] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [txid, setTxid] = useState('')

  const load = useCallback(async () => {
    const res = await fetch('/api/wallet/holdings?fresh=1')
    if (res.status === 401) return void (window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return setLoadError(data.error || 'Could not load your wallets.')
    setWallets((data.wallets as Wallet[]).filter((w) => w.chain === 'solana' && NAMES[w.kind]))
  }, [])

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const key = q.get('app') || ''
    const coinKey = q.get('coin') || ''
    const t = depositTarget(key, coinKey)
    setTarget(t ? { key, coinKey, ...t } : null)
    const a = q.get('amount') || ''
    if (/^\d+(\.\d+)?$/.test(a) && Number(a) > 0) setAmount(a)
    const pl = q.get('player')
    if (pl && /^[A-Za-z0-9-]{1,64}$/.test(pl)) setPlayer(pl)
    if (t) load()
  }, [load])

  const held = (w: Wallet) => w.tokens?.find((t) => t.mint === target?.coin.mint)?.amount ?? 0
  const enough = (w: Wallet) => !w.error && held(w) >= Number(amount)

  async function send() {
    const source = wallets?.find((w) => w.address === from)
    if (!target || !source) return
    setError('')
    setBusy(true)
    try {
      const prepare = () => post('/api/wallet/deposit', { action: 'prepare', app: target.key, coin: target.coinKey, amount, from, player })
      let prep: { id: string; reference: string; tx: string }
      let id: string
      if (source.kind === 'gobanq_keys') {
        // GoBanq builds and sends the transfer itself, with our reference; the server finds it by that reference.
        let got: typeof prep | undefined
        id = await sendFromGobanqAfter(async () => {
          const r = await prepare()
          got = r
          return { mint: target.coin.mint, to: target.app.pool, amount, reference: r.reference, from }
        })
        prep = got!
        // Tell the server which transaction to check; if this report is lost, it still finds it by reference.
        await post('/api/wallet/deposit', { action: 'sent', id: prep.id, txid: id }).catch(() => {})
      } else {
        prep = await prepare()
        const signed = await signInBrowserWallet(source.kind, NAMES[source.kind], source.address, prep.tx)
        ;({ txid: id } = await post('/api/wallet/deposit', { action: 'send', id: prep.id, signed }))
      }
      setTxid(id)
      // Tell the game a deposit started; it credits it only once its own server sees it confirmed.
      for (const origin of target.app.returnOrigins) {
        window.opener?.postMessage({ type: 'lw-deposit', status: 'sent', app: target.key, reference: prep.reference }, origin)
      }
    } catch (e) {
      const msg = (e as Error).message
      if (!/reject|cancel/i.test(msg)) setError(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="lw-account-page">
      <div className="lw-move-page">
        {target === null && <p className="lw-error" role="alert">This deposit link isn&apos;t valid.</p>}
        {target && (
          <>
            <h1 className="lw-heading-xl">{`Send ${target.coin.symbol} to ${target.app.name}`}</h1>

            {loadError && <p className="lw-error" role="alert">{loadError}</p>}
            {!wallets && !loadError && <p className="lw-move-note"><span className="lw-dots">Loading</span></p>}

            {wallets && wallets.length === 0 && (
              <div className="lw-section lw-form">
                <p className="lw-move-note">You don&apos;t have a verified Solana wallet yet.</p>
                <a className="lw-btn lw-btn-primary" href="/account">Connect a wallet</a>
              </div>
            )}

            {wallets && wallets.length > 0 && !txid && (
              <div className="lw-section lw-form">
                <div className="lw-move-amount">
                  <input className="lw-input" inputMode="decimal" aria-label={`Amount of ${target.coin.symbol}`} placeholder={`Amount of ${target.coin.symbol}`}
                    value={amount} disabled={busy} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
                </div>

                <div role="radiogroup" aria-label="From" className="lw-choice-list">
                  {wallets.map((w) => (
                    <button key={w.address} role="radio" aria-checked={w.address === from} className="lw-choice lw-choice-row"
                      disabled={busy || !enough(w)} onClick={() => setFrom(w.address)}>
                      <span className="lw-wallet-label">
                        <span className="lw-wallet-name">{NAMES[w.kind]}</span>
                        <span className="lw-wallet-addr">{shortenAddress(w.address)}</span>
                      </span>
                      <span>{w.error ? 'Unavailable' : `${fmt(held(w))} ${target.coin.symbol}`}</span>
                    </button>
                  ))}
                </div>

                {error && <p className="lw-error" role="alert">{error}</p>}

                <button className="lw-btn lw-btn-primary" disabled={busy || !from || !(Number(amount) > 0) || !wallets.some((w) => w.address === from && enough(w))} onClick={send}>
                  {busy
                    ? <span className="lw-dots">{`Approve it in ${NAMES[wallets.find((w) => w.address === from)?.kind ?? ''] ?? 'your wallet'}`}</span>
                    : `Send ${amount || 0} ${target.coin.symbol}`}
                </button>
              </div>
            )}

            {txid && (
              <div className="lw-section lw-form">
                <p className="lw-success">
                  {`Sent ${amount} ${target.coin.symbol} to ${target.app.name}. `}
                  <a href={`https://solscan.io/tx/${txid}`} target="_blank" rel="noopener">View on Solscan</a>
                </p>
                <button className="lw-btn lw-btn-connect" onClick={() => window.close()}>{`Back to ${target.app.name}`}</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
