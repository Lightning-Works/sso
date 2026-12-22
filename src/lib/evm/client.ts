/** Free, keyless connections to the EVM chains, with fallbacks. Server only. */
import { createPublicClient, fallback, http, type Chain, type PublicClient } from 'viem'
import { arbitrum, base, mainnet, optimism, polygon } from 'viem/chains'

export const FREE_RPCS: Record<string, string[]> = {
  ethereum: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org', 'https://1rpc.io/eth'],
  polygon: ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org', 'https://1rpc.io/matic'],
  base: ['https://base-rpc.publicnode.com', 'https://mainnet.base.org', 'https://base.drpc.org'],
  arbitrum: ['https://arbitrum-one-rpc.publicnode.com', 'https://arb1.arbitrum.io/rpc'],
  optimism: ['https://optimism-rpc.publicnode.com', 'https://mainnet.optimism.io'],
}
const CHAINS: Record<string, Chain> = { ethereum: mainnet, polygon, base, arbitrum, optimism }
const clients = new Map<string, PublicClient>()

/** Null for a chain we have no free connection to. Accepts "Ethereum" or "ethereum". */
export function evmClient(chainName: string): PublicClient | null {
  const key = chainName.toLowerCase()
  if (!Object.hasOwn(CHAINS, key)) return null
  let client = clients.get(key)
  if (!client) {
    client = createPublicClient({
      chain: CHAINS[key],
      transport: fallback(FREE_RPCS[key].map((url) => http(url, { timeout: 8000, retryCount: 1 }))),
    }) as PublicClient
    clients.set(key, client)
  }
  return client
}
