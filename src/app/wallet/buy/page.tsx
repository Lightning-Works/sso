'use client'

/**
 * /wallet/buy — buy Solana coins with a card. The card provider's panel (Ramp first) is embedded
 * here; GoBanq handles the payment, any conversion and the delivery to the chosen verified wallet.
 */
import { useCallback, useEffect, useState } from 'react'
import { shortenAddress } from '@/lib/wallets/types'
import { GOBANQ_ORIGIN, linkGobanqWallet } from '@/lib/wallets/gobanq'

interface Coin { key: string; symbol: string; name: string; logo: string | null; minUsd: number; maxUsd: number }
interface Wallet { chain: string; kind: string; address: string; game: boolean }
interface Order {
  orderId: string; status: string; symbol: string; usdAmount: number; destination: string; feePct: number
  delivered: number | null; tx: { delivery?: string }; createdAt: string
}

const NAMES: Record<string, string> = { phantom: 'Phantom', solflare: 'Solflare', gobanq_keys: 'GoBanq', lwb: 'LightningWorks Bot', metamask: 'MetaMask' }
const STATUS: Record<string, string> = {
  created: 'Waiting for payment', paid: 'Paid', arrived: 'Payment arrived', converting: 'Converting', sent: 'Sending',
  done: 'Delivered', refunded: 'Refunded', cancelled: 'Cancelled', 'failed-held': 'Held for review',
}
const FINAL = new Set(['done', 'refunded', 'cancelled'])

async function getJson(url: string) {
  const res = await fetch(url)
  const data = await res.json().catch(() => ({}))
  return { res, data }
}

export default function BuyCoins() {
  const [coins, setCoins] = useState<Coin[] | null>(null)
  const [off, setOff] = useState('')
  const [wallets, setWallets] = useState<Wallet[]>([])
  const [orders, setOrders] = useState<Order[]>([])
  const [coin, setCoin] = useState('')
  const [usd, setUsd] = useState('')
  const [dest, setDest] = useState('')
  const [panelUrl, setPanelUrl] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const loadWallets = useCallback(async () => {
    const { res, data } = await getJson('/api/wallet/holdings')
    if (res.status === 401) return void (window.location.href = '/login?next=/wallet/buy')
    const sol = ((data.wallets ?? []) as Wallet[]).filter((w) => w.chain === 'solana')
    setWallets(sol)
    setDest((d) => d || sol.find((w) => w.game)?.address || sol[0]?.address || '')
  }, [])

  const loadOrders = useCallback(async () => {
    const { res, data } = await getJson('/api/coinbuy/orders')
    if (res.ok) setOrders(data.orders ?? [])
  }, [])

  useEffect(() => {
    getJson('/api/coinbuy/coins').then(({ res, data }) => {
      if (!res.ok) return setOff(data.error || 'Card purchases are not available right now.')
      if (data.paused) return setOff('Card purchases are paused for now.')
      setCoins(data.coins ?? [])
    })
    loadWallets()
    loadOrders()
  }, [loadWallets, loadOrders])

  const live = orders.some((o) => !FINAL.has(o.status) && o.status !== 'failed-held')
  useEffect(() => {
    if (!panelUrl && !live) return
    const t = setInterval(loadOrders, 5000)
    return () => clearInterval(t)
  }, [panelUrl, live, loadOrders])

  const chosen = coins?.find((c) => c.key === coin)
  const amount = Number(usd)
  const amountOk = !!chosen && amount >= chosen.minUsd && amount <= chosen.maxUsd

  async function createWallet() {
    setError('')
    setBusy('wallet')
    try {
      await linkGobanqWallet()
      await loadWallets()
    } catch (e) {
      if ((e as Error).message !== 'cancelled') setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function buy() {
    setError('')
    setBusy('order')
    try {
      const res = await fetch('/api/coinbuy/order', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coin, usdAmount: amount, destination: dest }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const left = data.remaining_usd != null ? ` You can still buy $${data.remaining_usd} today.` : ''
        throw new Error((data.error || 'The purchase could not start.') + left)
      }
      setPanelUrl(data.panel?.url || '')
      loadOrders()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="lw-account-page">
      <div className="lw-move-page lw-buy-page">
        <h1 className="lw-heading-xl">Buy crypto</h1>

        {off && <p className="lw-move-note">{off}</p>}
        {!coins && !off && <p className="lw-move-note"><span className="lw-dots">Loading</span></p>}

        {coins && !panelUrl && (
          <div className="lw-section lw-form">
            <div role="radiogroup" aria-label="Coin" className="lw-coin-grid">
              {coins.map((c) => (
                <button key={c.key} role="radio" aria-checked={c.key === coin} className="lw-choice lw-coin-choice" disabled={!!busy} onClick={() => setCoin(c.key)}>
                  {c.logo && <img src={c.logo} alt="" className="lw-coin-logo" />}
                  <span>{c.symbol}</span>
                </button>
              ))}
            </div>

            {chosen && (
              <input className="lw-input" inputMode="decimal" aria-label="Amount in US dollars" placeholder={`$${chosen.minUsd} to $${chosen.maxUsd}`}
                value={usd} disabled={!!busy} onChange={(e) => setUsd(e.target.value.replace(/[^\d.]/g, ''))} />
            )}

            {wallets.length > 0 ? (
              <div role="radiogroup" aria-label="Send to" className="lw-choice-list">
                {wallets.map((w) => (
                  <button key={w.address} role="radio" aria-checked={w.address === dest} className="lw-choice lw-choice-row" disabled={!!busy} onClick={() => setDest(w.address)}>
                    <span className="lw-wallet-label">
                      <span className="lw-wallet-name">{NAMES[w.kind] ?? 'Wallet'}</span>
                      <span className="lw-wallet-addr">{shortenAddress(w.address)}</span>
                    </span>
                    <span>{w.game ? 'Game wallet' : ''}</span>
                  </button>
                ))}
              </div>
            ) : GOBANQ_ORIGIN ? (
              <button className="lw-btn lw-btn-connect" disabled={!!busy} onClick={createWallet}>
                {busy === 'wallet' ? <span className="lw-dots">Finish in your GoBanq wallet</span> : 'Create my wallet'}
              </button>
            ) : (
              <a className="lw-btn lw-btn-connect" href="/account">Connect a wallet</a>
            )}

            {error && <p className="lw-error" role="alert">{error}</p>}

            <button className="lw-btn lw-btn-primary" disabled={!!busy || !amountOk || !dest} onClick={buy}>
              {busy === 'order' ? <span className="lw-dots">Starting</span> : chosen && amountOk ? `Buy $${amount} of ${chosen.symbol}` : 'Buy'}
            </button>
          </div>
        )}

        {panelUrl && (
          <div className="lw-section lw-form">
            <iframe className="lw-buy-panel" src={panelUrl} title="Card payment" allow="camera; payment; clipboard-write; accelerometer; gyroscope; magnetometer" />
            <button className="lw-btn lw-btn-connect" onClick={() => { setPanelUrl(''); loadOrders() }}>Close</button>
          </div>
        )}

        {orders.length > 0 && (
          <div className="lw-section">
            <h2 className="lw-section-title">Purchases</h2>
            <div className="lw-choice-list">
              {orders.map((o) => (
                <div key={o.orderId} className="lw-receipt">
                  <div className="lw-choice-row">
                    <span>{`$${o.usdAmount} of ${o.symbol}`}</span>
                    <span>{STATUS[o.status] ?? o.status}</span>
                  </div>
                  <div className="lw-choice-row lw-receipt-detail">
                    <span>{new Date(o.createdAt).toLocaleString()}</span>
                    <span>{o.feePct ? `Our fee ${o.feePct}%` : 'No fee from us'}</span>
                  </div>
                  {o.delivered != null && (
                    <div className="lw-choice-row lw-receipt-detail">
                      <span>{`${o.delivered} ${o.symbol} to ${shortenAddress(o.destination)}`}</span>
                      {o.tx?.delivery && <a href={`https://solscan.io/tx/${o.tx.delivery}`} target="_blank" rel="noopener">Solscan</a>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
