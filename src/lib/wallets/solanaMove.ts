/**
 * Builds an UNSIGNED Solana transfer from one of a person's proven wallets to their game wallet,
 * and broadcasts it once their own wallet has signed. This server never holds or uses a key.
 * SOL and SPL tokens (classic and Token-2022). NFTs come later.
 */
import { Connection, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js'

const HELIUS_KEY = process.env.HELIUS_API_KEY || process.env.NEXT_PUBLIC_HELIUS_API_KEY
const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL')
// Wallets may add their own fee-priority or safety-check steps when signing; those can't move coins.
const WALLET_EXTRAS = new Set(['ComputeBudget111111111111111111111111111111', 'L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95'])
const TOKEN_PROGRAMS = new Set(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCQEpPDAvq6dhwq'])

export function rpc(): Connection {
  if (!HELIUS_KEY) throw new Error('solana_reader_not_configured')
  return new Connection(`https://mainnet.helius-rpc.com/?api-key=${HELIUS_KEY}`, 'confirmed')
}

/** "1.5" with 6 decimals -> 1500000n. Refuses more decimals than the coin has, and anything not a plain number. */
export function toBaseUnits(amount: string, decimals: number): bigint {
  if (!/^\d+(\.\d+)?$/.test(amount)) throw new Error('bad_amount')
  const [whole, frac = ''] = amount.split('.')
  if (frac.length > decimals) throw new Error('too_many_decimals')
  const units = BigInt(whole + frac.padEnd(decimals, '0'))
  if (units <= BigInt(0)) throw new Error('bad_amount')
  return units
}

function u64(n: bigint): Buffer {
  const b = Buffer.alloc(8)
  b.writeBigUInt64LE(n)
  return b
}

const ata = (owner: PublicKey, mint: PublicKey, program: PublicKey) =>
  PublicKey.findProgramAddressSync([owner.toBuffer(), program.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0]

/** Returns the unsigned transaction, base64, with the source wallet paying the fee. */
export async function buildMove(p: { from: string; to: string; mint: string | null; amount: string }): Promise<string> {
  const conn = rpc()
  const from = new PublicKey(p.from)
  const to = new PublicKey(p.to)
  const tx = new Transaction()

  if (!p.mint) {
    const lamports = toBaseUnits(p.amount, 9)
    tx.add(SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports }))
  } else {
    const mint = new PublicKey(p.mint)
    const mintInfo = await conn.getAccountInfo(mint)
    if (!mintInfo || !TOKEN_PROGRAMS.has(mintInfo.owner.toBase58())) throw new Error('not_a_token')
    const program = mintInfo.owner
    const decimals = mintInfo.data[44]
    const units = toBaseUnits(p.amount, decimals)

    const accounts = await conn.getParsedTokenAccountsByOwner(from, { mint })
    const source = accounts.value.find((a) => BigInt(a.account.data.parsed.info.tokenAmount.amount) >= units)
    if (!source) throw new Error('not_enough')
    const dest = ata(to, mint, program)

    // Create the game wallet's account for this coin if it has none yet (no-op if it exists).
    tx.add(new TransactionInstruction({
      programId: ATA_PROGRAM,
      keys: [
        { pubkey: from, isSigner: true, isWritable: true },
        { pubkey: dest, isSigner: false, isWritable: true },
        { pubkey: to, isSigner: false, isWritable: false },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: program, isSigner: false, isWritable: false },
      ],
      data: Buffer.from([1]),
    }))
    // TransferChecked: the chain itself refuses it if the mint or decimals don't match.
    tx.add(new TransactionInstruction({
      programId: program,
      keys: [
        { pubkey: source.pubkey, isSigner: false, isWritable: true },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: dest, isSigner: false, isWritable: true },
        { pubkey: from, isSigner: true, isWritable: false },
      ],
      data: Buffer.concat([Buffer.from([12]), u64(units), Buffer.from([decimals])]),
    }))
  }

  const { blockhash } = await conn.getLatestBlockhash('confirmed')
  tx.recentBlockhash = blockhash
  tx.feePayer = from
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64')
}

/**
 * Broadcasts a signed transaction, but only if it is exactly the kind we build: every signature
 * valid, the source wallet is the fee payer, and every instruction is a transfer to the game wallet.
 */
export async function sendSigned(p: { signed: string; from: string; to: string }): Promise<string> {
  const tx = Transaction.from(Buffer.from(p.signed, 'base64'))
  if (!tx.feePayer?.equals(new PublicKey(p.from))) throw new Error('wrong_payer')
  if (!tx.verifySignatures()) throw new Error('bad_signature')
  const to = new PublicKey(p.to)
  for (const ix of tx.instructions) {
    const prog = ix.programId.toBase58()
    if (WALLET_EXTRAS.has(prog)) continue
    if (ix.programId.equals(SystemProgram.programId)) {
      if (ix.data[0] !== 2 || !ix.keys[1]?.pubkey.equals(to)) throw new Error('not_a_move')
    } else if (ix.programId.equals(ATA_PROGRAM)) {
      if (!ix.keys[2]?.pubkey.equals(to)) throw new Error('not_a_move')
    } else if (TOKEN_PROGRAMS.has(prog)) {
      const dest = ix.keys[2]?.pubkey
      const mint = ix.keys[1]?.pubkey
      if (ix.data[0] !== 12 || !dest || !mint || !dest.equals(ata(to, mint, ix.programId))) throw new Error('not_a_move')
    } else throw new Error('not_a_move')
  }
  return rpc().sendRawTransaction(tx.serialize(), { skipPreflight: false })
}
