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

/** MetaMask by name. Never `window.ethereum`: with several wallets installed, Phantom and others take that over. */
const metaMaskProvider = async () => await evmConfig.connectors[0].getProvider() as EvmProvider

const shared = async (provider: EvmProvider) => (await provider.request({ method: 'eth_accounts' }) as string[] | null) ?? []

const openPicker = (provider: EvmProvider) => provider.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] })

const sign = async (provider: EvmProvider, account: string, message: string) =>
  await provider.request({ method: 'personal_sign', params: [stringToHex(message), account] }) as string

/** MetaMask is connected, but not with the account that has to sign. */
export class WrongAccountError extends Error {}

/**
 * Signs with one particular account. If this site can't see that account yet,
 * MetaMask's own account picker opens; `onChoose` runs just before it does.
 *
 * People often have several wallets installed, so the wallet this site is connected
 * to (say Phantom) is only used if it holds the account. Otherwise it's always MetaMask.
 * Talks to the wallet directly because wagmi's account list lags behind the picker.
 */
export async function signAsEvm(address: string, message: string, onChoose?: () => void): Promise<string> {
  const find = (accounts: readonly string[]) => accounts.find((a) => a.toLowerCase() === address.toLowerCase())

  const current = getAccount(evmConfig)
  if (current.connector && find(current.addresses ?? [])) {
    const provider = await current.connector.getProvider() as EvmProvider
    const account = find(await shared(provider))
    if (account) return sign(provider, account, message)
  }

  const provider = await metaMaskProvider()
  let accounts = await shared(provider)
  if (!find(accounts)) {
    onChoose?.()
    if (accounts.length === 0) await provider.request({ method: 'eth_requestAccounts', params: [] })
    else await openPicker(provider)
    accounts = await shared(provider)
  }
  const account = find(accounts)
  if (!account) throw new WrongAccountError(`${shortenAddress(address)} isn't connected to this site in MetaMask yet.`)
  return sign(provider, account, message)
}

/**
 * Connects MetaMask itself, even while the site is connected to another wallet, and
 * returns the accounts it shares. `pick` opens MetaMask's account picker first.
 */
export async function connectMetaMask(pick = false): Promise<string[]> {
  const provider = await metaMaskProvider()
  if (pick) await openPicker(provider)
  const connector = evmConfig.connectors[0]
  const current = getAccount(evmConfig)
  if (current.status !== 'connected' || current.connector.uid !== connector.uid) await connect(evmConfig, { connector })
  return shared(provider)
}
