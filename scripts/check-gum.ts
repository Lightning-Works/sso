/** Checks the gum code that can be checked without a server. Run: node --experimental-strip-types scripts/check-gum.ts (or any TypeScript runner). */
import assert from 'node:assert/strict'
// @ts-expect-error Node runs this file directly and needs the .ts ending
import { lowest, lowestHeld, type Rpc } from '../src/lib/gum/lwtLow.ts'

const c = (signature: string, slot: number, amount: number) => ({ signature, slot, amount: BigInt(amount) })
assert.equal(lowest(BigInt(500), []), BigInt(500))
assert.equal(lowest(BigInt(500), [c('a', 1, 500)]), BigInt(0), 'bought this week: counts from what was held before')
assert.equal(lowest(BigInt(500), [c('a', 2, 400), c('b', 1, -300)]), BigInt(100), 'sold, then bought back: the dip counts')
assert.equal(lowest(BigInt(500), [c('a', 5, 200), c('a', 5, -200)]), BigInt(500), 'moving between own wallets is not a dip')

// Two wallets; W1 moved 100 to W2 (one transaction), and W2 bought 50 two days ago. An old buy is out of the window.
const now = 1_800_000_000
const acc = (pubkey: string, amount: string) => ({ pubkey, account: { data: { parsed: { info: { tokenAmount: { amount, decimals: 1 } } } } } })
const bal = (owner: string, amount: string, mint = 'M') => ({ owner, mint, uiTokenAmount: { amount } })
const txs: Record<string, object> = {
  move: { slot: 20, meta: { err: null, preTokenBalances: [bal('W1', '1000')], postTokenBalances: [bal('W1', '900'), bal('W2', '100')] } },
  buy: { slot: 30, meta: { err: null, preTokenBalances: [bal('W2', '100'), bal('X', '9999')], postTokenBalances: [bal('W2', '600'), bal('X', '9499'), bal('W2', '7', 'OTHER')] } },
}
const fake: Rpc = async <T>(method: string, params: unknown[]) => {
  const first = params[0] as string
  if (method === 'getTokenAccountsByOwner') return { value: first === 'W1' ? [acc('A1', '900')] : first === 'W2' ? [acc('A2', '600')] : [] } as T
  if (method === 'getSignaturesForAddress') return [{ signature: 'move', blockTime: now - 3 * 86400, err: null }, ...(first === 'A2' ? [{ signature: 'buy', blockTime: now - 2 * 86400, err: null }, { signature: 'failed', blockTime: now, err: {} }] : [{ signature: 'old', blockTime: now - 8 * 86400, err: null }])] as T
  if (!txs[first]) throw new Error(`should not have read ${first}`)
  return txs[first] as T
}
assert.equal(await lowestHeld(fake, ['W1', 'W2'], 'M', now), 100)
assert.equal(await lowestHeld(fake, ['W3'], 'M', now), 0)
await assert.rejects(lowestHeld(async () => { throw new Error('down') }, ['W1'], 'M', now), 'unreadable is an error, not zero')
console.log('gum checks pass')
