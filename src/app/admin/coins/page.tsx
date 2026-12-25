'use client'

/**
 * /admin/coins — Crypto Coins: which Solana coins can be bought by card, purchase limits, card
 * providers, and recent orders. Everything is stored and enforced by GoBanq; this page only edits it.
 */
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

interface AdminCoin { key: string; symbol: string; name: string; mint: string; enabled: boolean; minUsd: number; maxUsd: number; maxImpactPct: number }
interface Settings { paused: boolean; providers: Record<string, boolean>; perPlayerDailyUsd: number; globalDailyUsd: number }
interface Check { name: string; symbol: string; decimals: number; problems: string[]; risks: string[]; route: unknown; impacts: { usd: number; impactPct: number }[] }
interface AdminOrder { orderId: string; status: string; symbol: string; usdAmount: number; createdAt: string; waiting?: string | null }

const PROVIDER_NAMES: Record<string, string> = { ramp: 'Ramp', test: 'Test payments' }

async function act<T = Record<string, unknown>>(action: string, fields: object = {}): Promise<T> {
  const res = await fetch('/api/admin/coinbuy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...fields }) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Something went wrong.')
  return data as T
}

export default function CryptoCoinsAdmin() {
  const router = useRouter()
  const [ok, setOk] = useState(false)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [coins, setCoins] = useState<AdminCoin[]>([])
  const [orders, setOrders] = useState<AdminOrder[]>([])
  const [limits, setLimits] = useState({ player: '', global: '' })
  const [mint, setMint] = useState('')
  const [check, setCheck] = useState<Check | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [s, o] = await Promise.all([
        act<{ settings: Settings; coins: AdminCoin[] }>('state'),
        act<{ orders: AdminOrder[] }>('orders', { limit: 50 }),
      ])
      setSettings(s.settings)
      setCoins(s.coins)
      setOrders(o.orders)
      setLimits({ player: String(s.settings.perPlayerDailyUsd ?? ''), global: String(s.settings.globalDailyUsd ?? '') })
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return router.push('/login')
      const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
      if (profile?.role !== 'admin' && profile?.role !== 'superadmin') return router.push('/account')
      setOk(true)
      load()
    })
  }, [router, load])

  async function run(key: string, fn: () => Promise<unknown>) {
    setError('')
    setBusy(key)
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const saveSettings = (patch: Partial<Settings>) => run('settings', async () => {
    const r = await act<{ settings: Settings }>('settings', { settings: patch })
    setSettings(r.settings)
  })

  if (!ok) return <div className="lw-account-page"><p className="lw-move-note"><span className="lw-dots">Loading</span></p></div>

  return (
    <div className="lw-account-page">
      <div className="lw-move-page">
        <div className="lw-choice-row">
          <h1 className="lw-heading-xl">Crypto Coins</h1>
          <a href="/admin" className="lw-link">Admin</a>
        </div>

        {error && <p className="lw-error" role="alert">{error}</p>}
        {!settings && !error && <p className="lw-move-note"><span className="lw-dots">Loading</span></p>}

        {settings && (
          <>
            <div className="lw-section lw-form">
              <h2 className="lw-section-title">Card purchases</h2>
              <button className={`lw-btn ${settings.paused ? 'lw-btn-primary' : 'lw-btn-connect'}`} disabled={!!busy} onClick={() => saveSettings({ paused: !settings.paused })}>
                {settings.paused ? 'Paused. Turn on' : 'On. Pause all purchases'}
              </button>
              <div className="lw-choice-list">
                {Object.entries(settings.providers ?? {}).map(([id, on]) => (
                  <button key={id} role="switch" aria-checked={on} className="lw-choice lw-choice-row" disabled={!!busy}
                    onClick={() => saveSettings({ providers: { ...settings.providers, [id]: !on } })}>
                    <span>{PROVIDER_NAMES[id] ?? id}</span>
                    <span>{on ? 'On' : 'Off'}</span>
                  </button>
                ))}
              </div>
              <label className="lw-admin-field">
                <span>Per player per day, USD</span>
                <input className="lw-input" inputMode="decimal" value={limits.player} onChange={(e) => setLimits({ ...limits, player: e.target.value.replace(/[^\d.]/g, '') })} />
              </label>
              <label className="lw-admin-field">
                <span>Everyone per day, USD</span>
                <input className="lw-input" inputMode="decimal" value={limits.global} onChange={(e) => setLimits({ ...limits, global: e.target.value.replace(/[^\d.]/g, '') })} />
              </label>
              <button className="lw-btn lw-btn-connect" disabled={!!busy || !limits.player || !limits.global}
                onClick={() => saveSettings({ perPlayerDailyUsd: Number(limits.player), globalDailyUsd: Number(limits.global) })}>
                Save limits
              </button>
            </div>

            <div className="lw-section lw-form">
              <h2 className="lw-section-title">Coins</h2>
              <div className="lw-choice-list">
                {coins.map((c) => (
                  <button key={c.key} role="switch" aria-checked={c.enabled} className="lw-choice lw-choice-row" disabled={!!busy}
                    onClick={() => run(c.key, async () => {
                      const r = await act<{ coin: AdminCoin }>('updateCoin', { key: c.key, fields: { enabled: !c.enabled } })
                      setCoins((cs) => cs.map((x) => (x.key === c.key ? r.coin : x)))
                    })}>
                    <span>{`${c.symbol}  $${c.minUsd} to $${c.maxUsd}`}</span>
                    <span>{c.enabled ? 'On' : 'Off'}</span>
                  </button>
                ))}
              </div>

              <h2 className="lw-section-title">Add a coin</h2>
              <div className="lw-move-amount">
                <input className="lw-input" aria-label="Token address" placeholder="Token address" value={mint} onChange={(e) => { setMint(e.target.value.trim()); setCheck(null) }} />
                <button className="lw-btn lw-btn-connect lw-move-max" disabled={!!busy || mint.length < 32}
                  onClick={() => run('check', async () => setCheck(await act<Check>('checkMint', { mint })))}>
                  {busy === 'check' ? <span className="lw-dots">Checking</span> : 'Check'}
                </button>
              </div>
              {check && (
                <div className="lw-receipt">
                  <div className="lw-choice-row"><span>{`${check.name} (${check.symbol})`}</span><span>{`${check.decimals} decimals`}</span></div>
                  {(check.impacts ?? []).map((i) => (
                    <div key={i.usd} className="lw-choice-row lw-receipt-detail"><span>{`Buying $${i.usd}`}</span><span>{`${i.impactPct}% price impact`}</span></div>
                  ))}
                  {!check.route && <p className="lw-error">No swap route from SOL.</p>}
                  {[...(check.problems ?? []), ...(check.risks ?? [])].map((p) => <p key={p} className="lw-error">{p}</p>)}
                  {!(check.problems ?? []).length && (
                    <button className="lw-btn lw-btn-primary" disabled={!!busy}
                      onClick={() => run('add', async () => { await act('addCoin', { mint, enabled: false }); setMint(''); setCheck(null); await load() })}>
                      Add it, switched off
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="lw-section">
              <h2 className="lw-section-title">Recent orders</h2>
              <div className="lw-choice-list">
                {orders.map((o) => (
                  <div key={o.orderId} className="lw-receipt">
                    <div className="lw-choice-row"><span>{`$${o.usdAmount} of ${o.symbol}`}</span><span>{o.status}</span></div>
                    <div className="lw-choice-row lw-receipt-detail">
                      <span>{new Date(o.createdAt).toLocaleString()}</span>
                      {o.status === 'failed-held' && (
                        <button className="lw-btn lw-btn-connect lw-move-max" disabled={!!busy} onClick={() => run(o.orderId, async () => { await act('retry', { orderId: o.orderId }); await load() })}>Retry</button>
                      )}
                    </div>
                    {o.waiting && <div className="lw-receipt-detail">{o.waiting}</div>}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
