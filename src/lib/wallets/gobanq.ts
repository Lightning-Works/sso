/**
 * GoBanq Keys, the self-custody wallet. It runs on its own origin in its own window, so this
 * page never sees the keys or the 12 words. It only gets an address and a signature back.
 * The messages are defined in the Go-Banq/Keys repo, docs/PROTOCOL.md.
 *
 * Switched off until NEXT_PUBLIC_GOBANQ_KEYS_ORIGIN is set.
 */
import { getChallenge, sendProof } from './linkWallet'

export const GOBANQ_ORIGIN = (process.env.NEXT_PUBLIC_GOBANQ_KEYS_ORIGIN || '').replace(/\/+$/, '')

interface Ready { hasWallet: boolean }

interface Session {
  ready: Promise<Ready>
  ask: <T>(type: string, payload?: object) => Promise<T>
  close: () => void
}

/** Opens the wallet window. Call straight from a click, or the browser will block the window. */
function openGobanq(): Session {
  const win = window.open(`${GOBANQ_ORIGIN}/?app=lightningworks`, 'gobanq-wallet', 'popup,width=440,height=760')
  if (!win) throw new Error('Your browser blocked the wallet window. Allow pop-ups and try again.')

  const waiting = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  let onReady: (r: Ready) => void = () => {}
  let onGone: (e: Error) => void = () => {}
  const readyP = new Promise<Ready>((resolve) => (onReady = resolve))
  const gone = new Promise<never>((_, reject) => (onGone = reject))
  gone.catch(() => {})

  const listen = (e: MessageEvent) => {
    if (e.origin !== GOBANQ_ORIGIN || e.source !== win || e.data?.gbk !== 1) return
    if (e.data.type === 'gbk-ready') return onReady(e.data.payload)
    const call = waiting.get(e.data.id)
    if (!call) return
    waiting.delete(e.data.id)
    if (e.data.ok) call.resolve(e.data.payload)
    else {
      const code = e.data.error?.code
      call.reject(new Error(
        code === 'USER_CANCELLED' ? 'cancelled'
        : code === 'NOT_PERMITTED' ? 'Finish what you were doing in your GoBanq wallet, go back to its home screen, then try again.'
        : e.data.error?.message || 'The wallet had a problem.'))
    }
  }
  window.addEventListener('message', listen)
  const watch = setInterval(() => win.closed && onGone(new Error('cancelled')), 500)

  return {
    ready: Promise.race([readyP, gone]),
    ask: <T>(type: string, payload?: object): Promise<T> => {
      const id = crypto.randomUUID()
      const reply = new Promise<unknown>((resolve, reject) => waiting.set(id, { resolve, reject }))
      win.postMessage({ gbk: 1, type, id, payload }, GOBANQ_ORIGIN)
      return Promise.race([reply, gone]) as Promise<T>
    },
    close: () => {
      clearInterval(watch)
      window.removeEventListener('message', listen)
      if (!win.closed) win.close()
    },
  }
}

/** Call straight from a click. Creates the wallet if there is none, then proves it to this account. */
export async function linkGobanqWallet(): Promise<void> {
  const s = openGobanq()
  try {
    const { hasWallet } = await s.ready
    const { addresses } = await s.ask<{ addresses: { solana: string } }>(hasWallet ? 'gbk-addresses' : 'gbk-create', hasWallet ? { chain: 'solana' } : undefined)
    const challenge = await getChallenge('solana', addresses.solana)
    const { signature } = await s.ask<{ signature: string }>('gbk-sign-message', { chain: 'solana', message: challenge.message })
    await sendProof('solana', 'gobanq', addresses.solana, challenge, base58ToBase64(signature))
  } finally {
    s.close()
  }
}

/** The coins GoBanq Keys can send, by mint (null = SOL). Matches the wallet's own compiled-in list. */
export const GOBANQ_ASSETS: Record<string, string> = {
  sol: 'sol',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'usdc',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'usdt',
  '3vgopg7xm3EWkXfxmWPUpcf7g939hecfqg18sLuXDzVt': 'harold',
  Z7VPiaavgGe73ab7S9C6uEhT24WB8zGSXCL644p3HN7: 'lw',
}

interface GobanqSend { mint: string | null; to: string; amount: string; reference?: string; from?: string }

/** Call straight from a click. The wallet builds, shows and signs the transfer itself. */
export async function sendFromGobanq(p: GobanqSend): Promise<string> {
  return sendFromGobanqAfter(async () => p)
}

/**
 * Same, but the wallet window opens first (still inside the click, so it isn't blocked) while
 * `details` is fetched, e.g. a deposit's one-time reference from the server.
 * The reference is added read-only to the transfer (Solana Pay style).
 */
export async function sendFromGobanqAfter(details: () => Promise<GobanqSend>): Promise<string> {
  const s = openGobanq()
  try {
    const [p] = await Promise.all([details(), s.ready])
    if (p.from) {
      // Coins sent from a different GoBanq wallet than the one chosen would never be matched.
      const { addresses } = await s.ask<{ addresses: { solana?: string } }>('gbk-addresses', { chain: 'solana' })
      if (addresses?.solana !== p.from) throw new Error('This GoBanq wallet is not the one you picked. Open the right one and try again.')
    }
    const asset = GOBANQ_ASSETS[p.mint ?? 'sol']
    if (!asset) throw new Error("Your GoBanq wallet can't send this coin yet.")
    const { txid } = await s.ask<{ txid: string }>('gbk-send', {
      chain: 'solana', asset, to: p.to, amount: p.amount, ...(p.reference ? { reference: p.reference } : {}),
    })
    return txid
  } finally {
    s.close()
  }
}

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
/** The wallet signs in base58, our server takes base64. Signatures are always 64 bytes. */
export function base58ToBase64(text: string): string {
  let n = BigInt(0)
  for (const c of text) {
    const digit = ALPHABET.indexOf(c)
    if (digit < 0) throw new Error('The wallet sent a bad signature.')
    n = n * BigInt(58) + BigInt(digit)
  }
  const hex = n.toString(16).padStart(128, '0')
  if (hex.length !== 128) throw new Error('The wallet sent a bad signature.')
  return btoa(hex.match(/../g)!.map((b) => String.fromCharCode(parseInt(b, 16))).join(''))
}
