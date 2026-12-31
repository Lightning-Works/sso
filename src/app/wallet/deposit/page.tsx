'use client'

/**
 * /wallet/deposit?app=sphere-hunter&coin=lwt&amount=N[&player=<game player id>] — send a coin from one of your verified
 * wallets into a game's pool (e.g. $LWT for Sphere Hunter Mana). The game opens this in a new tab;
 * once sent, the tab tells the game (allowed origins only) and the game's server credits it after
 * the network finalizes it. Approved and signed in the person's own wallet. After sending, the page follows the
 * deposit through Approved, Sent and Confirmed (POST /api/wallet/deposit action 'status').
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { shortenAddress } from '@/lib/wallets/types'
import { depositTarget, type DepositApp, type DepositCoin } from '@/lib/wallets/depositApps'
import { post, signInBrowserWallet } from '@/lib/wallets/browserSign'
import { GOBANQ_ORIGIN, sendFromGobanqAfter } from '@/lib/wallets/gobanq'

interface Token { mint: string; amount: number; logo?: string | null }
interface Wallet { chain: string; kind: string; address: string; sol?: number; tokens?: Token[]; error?: string }
type Phase = 'confirming' | 'confirmed' | 'failed' | 'slow'

const NAMES: Record<string, string> = { phantom: 'Phantom', solflare: 'Solflare', ...(GOBANQ_ORIGIN ? { gobanq_keys: 'GoBanq' } : {}) }
const LOGOS: Record<string, string> = { phantom: '/phantom_logo.png', solflare: '/solflare_logo.png' }
/** A plain transfer costs about 0.000005 SOL; wallets may add a small priority fee. Below this, it can't pay. */
const FEE_SOL = 0.0001
const POLL_MS = 8_000
/** Finalizing usually takes under a minute; after this the page stops asking and says it's still on its way. */
const POLL_FOR_MS = 10 * 60_000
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
  const [phase, setPhase] = useState<Phase>('confirming')
  const depositId = useRef('')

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

  const token = (w: Wallet) => w.tokens?.find((t) => t.mint === target?.coin.mint)
  const held = (w: Wallet) => token(w)?.amount ?? 0
  const canPayFee = (w: Wallet) => (w.sol ?? 0) >= FEE_SOL
  const enough = (w: Wallet) => !w.error && held(w) >= Number(amount) && canPayFee(w)
  const coinLogo = wallets?.map(token).find((t) => t?.logo)?.logo ?? null
  const chosen = wallets?.find((w) => w.address === from)

  // One wallet that can pay: pick it. A chosen wallet that no longer can (amount changed): unpick it.
  useEffect(() => {
    if (!wallets || busy || txid) return
    const able = wallets.filter(enough)
    if (chosen && !enough(chosen)) setFrom('')
    else if (!from && able.length === 1) setFrom(able[0].address)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallets, amount])

  // After sending, follow the deposit until the network finalizes it.
  useEffect(() => {
    if (!txid || !depositId.current) return
    const started = Date.now()
    let stop = false
    const tick = async () => {
      if (stop) return
      try {
        const { status } = await post('/api/wallet/deposit', { action: 'status', id: depositId.current })
        if (status === 'confirmed') return void setPhase('confirmed')
        if (status === 'failed' || status === 'expired') return void setPhase('failed')
      } catch {}
      if (Date.now() - started > POLL_FOR_MS) return void setPhase('slow')
      setTimeout(tick, POLL_MS)
    }
    const first = setTimeout(tick, POLL_MS)
    return () => { stop = true; clearTimeout(first) }
  }, [txid])

  function reason(w: Wallet): string {
    if (w.error) return 'Unavailable'
    if (held(w) < Number(amount)) return `Not enough ${target?.coin.symbol}`
    if (!canPayFee(w)) return 'Needs SOL for the fee'
    return ''
  }

  async function send() {
    const source = chosen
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
      depositId.current = prep.id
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

  const symbol = target?.coin.symbol ?? ''
  const canSend = !busy && !!chosen && Number(amount) > 0 && enough(chosen)

  return (
    <div className="lw-account-page">
      <div className="lw-move-page">
        {target === null && <p className="lw-error" role="alert">This deposit link isn&apos;t valid.</p>}
        {target && (
          <>
            <h1 className="lw-heading-xl">{`Add ${symbol} to ${target.app.name}`}</h1>

            {loadError && <p className="lw-error" role="alert">{loadError}</p>}
            {!wallets && !loadError && <p className="lw-move-note"><span className="lw-dots">Loading your wallets</span></p>}

            {wallets && wallets.length === 0 && (
              <div className="lw-section lw-form">
                <p className="lw-move-note">You don&apos;t have a verified Solana wallet yet.</p>
                <a className="lw-btn lw-btn-primary" href="/account">Connect a wallet</a>
              </div>
            )}

            {wallets && wallets.length > 0 && !txid && (
              <div className="lw-section lw-form lw-deposit">
                <div className="lw-deposit-amount">
                  <input className="lw-deposit-input" inputMode="decimal" aria-label={`Amount of ${symbol}`} placeholder="0"
                    value={amount} disabled={busy} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
                  <span className="lw-deposit-unit">
                    {coinLogo && <img className="lw-coin-logo" src={coinLogo} alt="" />}
                    {symbol}
                  </span>
                  {chosen && held(chosen) > 0 && (
                    <button className="lw-btn lw-deposit-max" disabled={busy} onClick={() => setAmount(String(held(chosen)))}>Max</button>
                  )}
                </div>

                <div className="lw-deposit-label">From</div>
                <div role="radiogroup" aria-label="From" className="lw-choice-list">
                  {wallets.map((w) => {
                    const why = reason(w)
                    return (
                      <button key={w.address} role="radio" aria-checked={w.address === from} className="lw-choice lw-choice-row"
                        disabled={busy || !!why} onClick={() => setFrom(w.address)}>
                        <span className="lw-wallet-label">
                          {LOGOS[w.kind] && <img className="lw-coin-logo" src={LOGOS[w.kind]} alt="" />}
                          <span className="lw-wallet-name">{NAMES[w.kind]}</span>
                          <span className="lw-wallet-addr">{shortenAddress(w.address)}</span>
                        </span>
                        <span className="lw-deposit-balance">
                          {!w.error && <span>{`${fmt(held(w))} ${symbol}`}</span>}
                          {why && <span className="lw-deposit-why">{why}</span>}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <dl className="lw-receipt lw-deposit-summary">
                  <div><dt>To</dt><dd>
                    <a className="lw-link" href={`https://solscan.io/account/${target.app.pool}`} target="_blank" rel="noopener">
                      {`${target.app.name} pool ${shortenAddress(target.app.pool)}`}
                    </a>
                  </dd></div>
                  {player && <div><dt>Player</dt><dd>{player}</dd></div>}
                  <div><dt>Network fee</dt><dd>{`Under ${FEE_SOL} SOL`}</dd></div>
                </dl>

                {error && <p className="lw-error" role="alert">{error}</p>}

                <button className="lw-btn lw-btn-primary" disabled={!canSend} onClick={send}>
                  {busy
                    ? <span className="lw-dots">{`Approve it in ${chosen ? NAMES[chosen.kind] : 'your wallet'}`}</span>
                    : `Send ${amount || 0} ${symbol}`}
                </button>
              </div>
            )}

            {txid && (
              <div className="lw-section lw-form lw-deposit">
                <p className="lw-deposit-total">
                  {coinLogo && <img className="lw-coin-logo" src={coinLogo} alt="" />}
                  {`${amount} ${symbol}`}
                </p>
                <ol className="lw-steps">
                  <li data-state="done">Approved in your wallet</li>
                  <li data-state="done">Sent to {target.app.name}</li>
                  <li data-state={phase === 'confirmed' ? 'done' : phase === 'failed' ? 'failed' : 'active'}>
                    {phase === 'confirmed' && 'Confirmed on Solana'}
                    {phase === 'confirming' && <span className="lw-dots">Confirming on Solana</span>}
                    {phase === 'slow' && 'Still confirming on Solana'}
                    {phase === 'failed' && "Didn't confirm"}
                  </li>
                </ol>
                {phase === 'failed' && (
                  <p className="lw-error" role="alert">
                    The network didn&apos;t finish this transfer. If the coins left your wallet, {target.app.name} still gets them once it does.
                  </p>
                )}
                <a className="lw-link lw-deposit-link" href={`https://solscan.io/tx/${txid}`} target="_blank" rel="noopener">View on Solscan</a>
                <button className={`lw-btn ${phase === 'confirmed' ? 'lw-btn-primary' : 'lw-btn-connect'}`} onClick={() => window.close()}>
                  {`Back to ${target.app.name}`}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
