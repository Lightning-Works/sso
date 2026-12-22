/**
 * Who owns a Portal, checked hard enough to give something away on it. Server only.
 *
 * Several unrelated providers are asked for the owner now AND in Ethereum's last finalized block
 * (about 15 minutes ago). At least two must answer and every answer must be the same. So neither
 * a seller who just sold, a buyer whose purchase could still be undone, nor one lying provider passes.
 */
import { createPublicClient, http, parseAbi, type Hex } from 'viem'
import { mainnet } from 'viem/chains'
import { FREE_RPCS } from '@/lib/evm/client'
import { PORTAL_CONTRACT } from '../config'
import { LATER, MirrorError } from './errors'

const ABI = parseAbi(['function ownerOf(uint256) view returns (address)'])

const clients = FREE_RPCS.ethereum.map((url) => createPublicClient({ chain: mainnet, transport: http(url, { timeout: 6000, retryCount: 1 }) }))

export async function settledOwner(tokenId: number): Promise<string> {
  const read = { address: PORTAL_CONTRACT as Hex, abi: ABI, functionName: 'ownerOf', args: [BigInt(tokenId)] } as const
  const answers = await Promise.allSettled(
    clients.map((c) => Promise.all([c.readContract({ ...read, blockTag: 'latest' }), c.readContract({ ...read, blockTag: 'finalized' })]))
  )
  return agreedOwner(answers.map((a) => (a.status === 'fulfilled' ? a.value : null)))
}

export function agreedOwner(answers: (readonly [string, string] | null)[]): string {
  const given = answers.filter((a) => a !== null)
  if (given.length < 2) throw new MirrorError(503, LATER)
  const owners = new Set(given.flat().map((o) => o.toLowerCase()))
  if (owners.size !== 1) throw new MirrorError(409, 'This Portal changed hands recently. Please try again in about 20 minutes.')
  return [...owners][0]
}
