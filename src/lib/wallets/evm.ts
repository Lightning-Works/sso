/**
 * EVM Wallet Module (MetaMask, WalletConnect, etc.)
 * Uses wagmi + viem for wallet connections
 */

import { http, createConfig } from 'wagmi'
import { mainnet, polygon, base, bsc } from 'wagmi/chains'
import { connect, getAccount } from 'wagmi/actions'
import { metaMask } from 'wagmi/connectors'
import { stringToHex } from 'viem'
import type { ConnectedWallet } from './types'
import { shortenAddress } from './types'

// Wagmi config — Ethereum, Polygon, Base, BSC
export const evmConfig = createConfig({
  chains: [mainnet, polygon, base, bsc],
  connectors: [
    metaMask(),
  ],
  transports: {
    [mainnet.id]: http(),
    [polygon.id]: http(),
    [base.id]: http(),
    [bsc.id]: http(),
  },
})

// Chain name lookup
const chainNames: Record<number, string> = {
  1: 'Ethereum',
  137: 'Polygon',
  8453: 'Base',
  56: 'BSC',
}

export function getChainName(chainId: number): string {
  return chainNames[chainId] || `Chain ${chainId}`
}

export function formatEvmWallet(address: string, chainId: number): ConnectedWallet {
  return {
    chain: 'evm',
    provider: 'metamask',
    address,
    displayAddress: shortenAddress(address),
    chainId,
    chainName: getChainName(chainId),
  }
}

type EvmProvider = { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> }

/** MetaMask is connected, but not with the account that has to sign. */
export class WrongAccountError extends Error {}

/**
 * Signs with one particular account. If this site can't see that account yet,
 * MetaMask's own account picker opens; `onChoose` runs just before it does.
 * Talks to the wallet directly because wagmi's account list lags behind the picker.
 */
export async function signAsEvm(address: string, message: string, onChoose?: () => void): Promise<string> {
  const connector = getAccount(evmConfig).connector ?? evmConfig.connectors[0]
  const provider = await connector.getProvider() as EvmProvider
  const shared = async () => (await provider.request({ method: 'eth_accounts' }) as string[] | null) ?? []
  const find = (accounts: string[]) => accounts.find((a) => a.toLowerCase() === address.toLowerCase())

  let accounts = await shared()
  if (!find(accounts)) {
    onChoose?.()
    if (accounts.length === 0 && getAccount(evmConfig).status !== 'connected') {
      await connect(evmConfig, { connector })
    } else {
      await provider.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] })
    }
    accounts = await shared()
  }
  const account = find(accounts)
  if (!account) throw new WrongAccountError(`This Portal is in ${shortenAddress(address)}. Choose that account in MetaMask.`)
  return await provider.request({ method: 'personal_sign', params: [stringToHex(message), account] }) as string
}
