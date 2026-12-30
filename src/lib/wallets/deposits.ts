/**
 * Deposits: a person sends a coin from their OWN proven wallet into an app's pool wallet, e.g.
 * $LWT into Sphere Hunter to buy Mana. Solana Pay style: each deposit gets a one-time reference
 * key, added as a read-only account to the transfer, so the deposit can be found on chain and
 * credited exactly once. This server never holds or uses a key. Needs a service-role client.
 *
 * Only the pools and coins listed in DEPOSIT_APPS can ever receive anything.
 */
import { randomBytes } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PublicKey, SystemProgram, Transaction, TransactionInstruction, type TokenBalance } from '@solana/web3.js'
import { rpc, toBaseUnits } from './solanaMove'
import { DEPOSIT_APPS, depositTarget, TOKEN_2022 } from './depositApps'

export { DEPOSIT_APPS, depositTarget }

const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
// Wallets may add their own fee-priority or safety-check steps when signing; those can't move coins.
const WALLET_EXTRAS = new Set(['ComputeBudget111111111111111111111111111111', 'L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95'])

/** Open deposits a person may start in an hour. */
const MAX_STARTED_PER_HOUR = 10
/** A deposit nobody sent is given up after this long. */
const EXPIRE_MS = 24 * 3600_000

const ataOf = (owner: PublicKey, mint: PublicKey, program: PublicKey) =>
  PublicKey.findProgramAddressSync([owner.toBuffer(), program.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0]

function u64(n: bigint): Buffer {
  const b = Buffer.alloc(8)
  b.writeBigUInt64LE(n)
  return b
}

/** "1500000" with 6 decimals -> "1.5". */
export function fromBaseUnits(units: string, decimals: number): string {
  const padded = units.padStart(decimals + 1, '0')
  const whole = padded.slice(0, padded.length - decimals)
  const frac = padded.slice(padded.length - decimals).replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : whole
}

export class DepositError extends Error {}

/** Records a new deposit and returns the unsigned transfer (base64) for the person's wallet to sign. */
export async function startDeposit(db: SupabaseClient, p: { userId: string; app: string; coin: string; amount: string; from: string; player: string | null }) {
  const target = depositTarget(p.app, p.coin)
  if (!target) throw new DepositError('bad_target')
  const { coin, app } = target
  const units = toBaseUnits(p.amount, coin.decimals)
  if (units > toBaseUnits(String(coin.maxWhole), coin.decimals)) throw new DepositError('too_much')

  const since = new Date(Date.now() - 3600_000).toISOString()
  const recent = await db.from('app_deposits').select('id', { count: 'exact', head: true }).eq('user_id', p.userId).gte('created_at', since)
  if (recent.error) throw new DepositError('failed')
  if ((recent.count ?? 0) >= MAX_STARTED_PER_HOUR) throw new DepositError('too_many')

  const conn = rpc()
  const from = new PublicKey(p.from)
  const mint = new PublicKey(coin.mint)
  const program = new PublicKey(coin.program)
  const pool = new PublicKey(app.pool)
  const reference = new PublicKey(randomBytes(32))

  const accounts = await conn.getParsedTokenAccountsByOwner(from, { mint })
  const source = accounts.value.find((a) => BigInt(a.account.data.parsed.info.tokenAmount.amount) >= units)
  if (!source) throw new DepositError('not_enough')
  const dest = ataOf(pool, mint, program)

  const tx = new Transaction()
  // Create the pool's account for this coin if it has none yet (no-op if it exists).
  tx.add(new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: from, isSigner: true, isWritable: true },
      { pubkey: dest, isSigner: false, isWritable: true },
      { pubkey: pool, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: program, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  }))
  // TransferChecked, with the reference as an extra read-only account (Solana Pay).
  tx.add(new TransactionInstruction({
    programId: program,
    keys: [
      { pubkey: source.pubkey, isSigner: false, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: dest, isSigner: false, isWritable: true },
      { pubkey: from, isSigner: true, isWritable: false },
      { pubkey: reference, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([Buffer.from([12]), u64(units), Buffer.from([coin.decimals])]),
  }))
  const { blockhash } = await conn.getLatestBlockhash('confirmed')
  tx.recentBlockhash = blockhash
  tx.feePayer = from

  const { data, error } = await db.from('app_deposits').insert({
    app: p.app, user_id: p.userId, coin: p.coin, mint: coin.mint, pool: app.pool, amount_units: units.toString(),
    decimals: coin.decimals, reference: reference.toBase58(), from_address: p.from, player: p.player,
  }).select('id').single()
  if (error || !data) throw new DepositError('failed')
  return { id: data.id as string, reference: reference.toBase58(), tx: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64') }
}

interface Row {
  id: string; app: string; user_id: string; coin: string; mint: string; pool: string; amount_units: string; decimals: number
  reference: string; from_address: string; tx_signature: string | null; status: string; created_at: string
}

/**
 * Broadcasts the signed deposit, but only if it is exactly what we built for this deposit: every
 * signature valid, the source wallet pays, one TransferChecked of exactly this amount of this coin
 * to the pool, carrying this reference, and nothing else that can move coins.
 */
export async function sendDeposit(db: SupabaseClient, p: { userId: string; id: string; signed: string }): Promise<string> {
  const { data: row } = await db.from('app_deposits').select('*').eq('id', p.id).eq('user_id', p.userId).maybeSingle<Row>()
  if (!row || row.status !== 'started') throw new DepositError('not_open')

  const tx = Transaction.from(Buffer.from(p.signed, 'base64'))
  const from = new PublicKey(row.from_address)
  if (!tx.feePayer?.equals(from)) throw new DepositError('wrong_payer')
  if (!tx.verifySignatures()) throw new DepositError('bad_signature')

  const mint = new PublicKey(row.mint)
  const pool = new PublicKey(row.pool)
  const reference = new PublicKey(row.reference)
  let transfers = 0
  for (const ix of tx.instructions) {
    const prog = ix.programId.toBase58()
    if (WALLET_EXTRAS.has(prog)) continue
    if (ix.programId.equals(ATA_PROGRAM)) {
      if (!ix.keys[2]?.pubkey.equals(pool) || !ix.keys[3]?.pubkey.equals(mint)) throw new DepositError('not_a_deposit')
      continue
    }
    if (prog !== TOKEN_2022 && prog !== 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') throw new DepositError('not_a_deposit')
    const dest = ataOf(pool, mint, ix.programId)
    const ok = ix.data.length === 10 && ix.data[0] === 12
      && ix.data.readBigUInt64LE(1).toString() === String(row.amount_units) && ix.data[9] === row.decimals
      && ix.keys[1]?.pubkey.equals(mint) && ix.keys[2]?.pubkey.equals(dest) && ix.keys[3]?.pubkey.equals(from)
      && ix.keys.some((k) => k.pubkey.equals(reference))
    if (!ok) throw new DepositError('not_a_deposit')
    transfers++
  }
  if (transfers !== 1) throw new DepositError('not_a_deposit')

  const signature = await rpc().sendRawTransaction(tx.serialize(), { skipPreflight: false })
  await db.from('app_deposits').update({ status: 'sent', tx_signature: signature, updated_at: new Date().toISOString() })
    .eq('id', row.id).eq('status', 'started')
  return signature
}

/**
 * Checks open deposits on chain. One is "confirmed" only when its transaction is FINALIZED, carries
 * its reference, did not fail, and the pool's account for that coin went up by exactly its amount.
 * A transaction can confirm only one deposit (the database refuses a second use of a signature).
 */
const lastCheck = new Map<string, number>()
/** Games poll often; the chain is checked at most this often per app (saves RPC credits). */
const CHECK_EVERY_MS = 15_000

export async function checkPending(db: SupabaseClient, app: string, limit = 20): Promise<void> {
  if (Date.now() - (lastCheck.get(app) ?? 0) < CHECK_EVERY_MS) return
  lastCheck.set(app, Date.now())
  const { data } = await db.from('app_deposits').select('*').eq('app', app).in('status', ['started', 'sent'])
    .order('created_at', { ascending: true }).limit(limit)
  const rows = (data ?? []) as Row[]
  if (!rows.length) return
  const conn = rpc()
  const now = Date.now()

  for (const row of rows) {
    try {
      let signature = row.tx_signature
      if (!signature) {
        // Sent some other way than our page (or our save was lost): find it by its reference.
        const found = await conn.getSignaturesForAddress(new PublicKey(row.reference), { limit: 5 }, 'finalized')
        signature = found.find((s) => !s.err)?.signature ?? null
      }
      const set = async (fields: Record<string, unknown>) => {
        const { error } = await db.from('app_deposits').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', row.id).in('status', ['started', 'sent'])
        // Signature already used by another deposit: this one doesn't get it.
        if (error?.code === '23505') {
          await db.from('app_deposits').update({ status: 'failed', note: 'transaction_already_used', updated_at: new Date().toISOString() }).eq('id', row.id)
        }
      }
      if (!signature) {
        if (now - Date.parse(row.created_at) > EXPIRE_MS) await set({ status: 'expired' })
        continue
      }
      const tx = await conn.getParsedTransaction(signature, { commitment: 'finalized', maxSupportedTransactionVersion: 0 })
      if (!tx) {
        // Not finalized yet, or dropped. Give up on a dropped one after the expiry window.
        if (now - Date.parse(row.created_at) > EXPIRE_MS) await set({ status: 'failed', note: 'never_finalized', tx_signature: signature })
        continue
      }
      if (tx.meta?.err) { await set({ status: 'failed', note: 'transaction_failed', tx_signature: signature }); continue }
      const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58())
      const balance = (list: TokenBalance[] | null | undefined) =>
        (list ?? []).filter((b) => b.owner === row.pool && b.mint === row.mint).reduce((sum, b) => sum + BigInt(b.uiTokenAmount.amount), BigInt(0))
      const delta = balance(tx.meta?.postTokenBalances) - balance(tx.meta?.preTokenBalances)
      if (!keys.includes(row.reference) || delta.toString() !== String(row.amount_units)) {
        await set({ status: 'failed', note: 'amount_or_reference_mismatch', tx_signature: signature })
        continue
      }
      await set({ status: 'confirmed', tx_signature: signature, confirmed_at: new Date().toISOString() })
    } catch (e) {
      console.error('deposit check failed:', row.id, e instanceof Error ? e.message : e)
    }
  }
}
