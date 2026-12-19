/**
 * Proving that a person controls a wallet. Server only.
 *
 * The server writes a short message naming the account and the wallet, the wallet signs it, and
 * the server checks the signature. The message carries a code only the server can make, so
 * nothing needs storing between the two steps and an old or edited message is refused.
 */
import { createHmac, createPublicKey, timingSafeEqual, verify as verifyBytes } from 'crypto'
import { PublicKey } from '@solana/web3.js'
import { getAddress, isAddress, verifyMessage, type Hex } from 'viem'
import { validateDiviAddress, verifyDiviSignature } from './divi'

export type ProvableChain = 'solana' | 'evm' | 'divi'
export const isProvable = (chain: unknown): chain is ProvableChain => chain === 'solana' || chain === 'evm' || chain === 'divi'

const FRESH_MS = 10 * 60 * 1000

/** The address in its normal form, or null if it isn't one. */
export function tidyAddress(chain: ProvableChain, address: unknown): string | null {
  if (typeof address !== 'string') return null
  if (chain === 'evm') return isAddress(address, { strict: false }) ? getAddress(address) : null
  if (chain === 'divi') return validateDiviAddress(address) ? address : null
  try {
    const key = new PublicKey(address)
    return key.toBase58() === address ? address : null
  } catch {
    return null
  }
}

/** How an address is compared. Only EVM addresses ignore capitals. */
export const proofKey = (chain: string, address: string): string => `${chain}:${chain === 'evm' ? address.toLowerCase() : address}`

export interface Claim {
  userId: string
  /** Shown in the message, so nobody is tricked into signing for someone else's account. */
  account: string
  chain: ProvableChain
  address: string
  /** When the message was made, in milliseconds. */
  at: number
}

function code(claim: Claim, secret: string): string {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['lw-wallet-proof-v1', claim.userId, claim.account, claim.chain, claim.address, claim.at]))
    .digest('hex')
    .slice(0, 32)
}

export function claimMessage(claim: Claim, secret: string): string {
  return [
    'Link this wallet to your LightningWorks account.',
    '',
    "Signing is free and can't move your coins.",
    '',
    `Account: ${claim.account}`,
    `Wallet: ${claim.address}`,
    `Code: ${claim.at}-${code(claim, secret)}`,
  ].join('\n')
}

/** True if the server made this exact message recently. */
export function claimIsOurs(claim: Claim, message: string, secret: string, now = Date.now()): boolean {
  if (!Number.isSafeInteger(claim.at) || claim.at > now + 60_000 || now - claim.at > FRESH_MS) return false
  const expected = Buffer.from(claimMessage(claim, secret))
  const given = Buffer.from(message)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

// A few special points on the curve accept signatures nobody made. No real wallet has one, but
// well-known addresses do, such as Solana's all-ones System Program address.
const P = (BigInt(1) << BigInt(255)) - BigInt(19)
const FORGEABLE = new Set([
  BigInt(0), BigInt(1), P - BigInt(1),
  BigInt('0x05fc536d880238b13933c6d305acdfd5f098eff289f4c345b027b2c28f95e826'),
  BigInt('0x7a03ac9277fdc74ec6cc392cfa53202a0f67100d760b3cba4fd84d3d706a17c7'),
])
function isForgeable(raw: Uint8Array): boolean {
  const bytes = Buffer.from(raw).reverse()
  bytes[0] &= 0x7f
  const y = BigInt('0x' + bytes.toString('hex'))
  return y >= P || FORGEABLE.has(y)
}

function solanaSigned(address: string, message: string, signature: string): boolean {
  const sig = Buffer.from(signature, 'base64')
  if (sig.length !== 64) return false
  const raw = new PublicKey(address).toBytes()
  if (!PublicKey.isOnCurve(raw) || isForgeable(raw)) return false
  // The fixed header that marks the next 32 bytes as an Ed25519 public key.
  const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw])
  return verifyBytes(null, Buffer.from(message), createPublicKey({ key: der, format: 'der', type: 'spki' }), sig)
}

export async function isSigned(chain: ProvableChain, address: string, message: string, signature: string): Promise<boolean> {
  try {
    if (chain === 'solana') return solanaSigned(address, message, signature)
    if (chain === 'evm') return await verifyMessage({ address: address as Hex, message, signature: signature as Hex })
    return await verifyDiviSignature(address, message, signature)
  } catch {
    return false
  }
}
