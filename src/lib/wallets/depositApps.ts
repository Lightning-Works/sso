/**
 * The ONLY pools and coins a deposit can go to (shared by the deposit page and the server).
 * Adding a game or a coin here is the one way to open a new deposit route.
 */
export const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'

export interface DepositCoin { symbol: string; mint: string; decimals: number; program: string; maxWhole: number }
export interface DepositApp { name: string; pool: string; coins: Record<string, DepositCoin>; returnOrigins: string[] }

export const DEPOSIT_APPS: Record<string, DepositApp> = {
  'sphere-hunter': {
    name: 'Sphere Hunter',
    pool: 'DoFitFVWTjgBu7nwxhmMZ5Af38wLHVTZW4gEAHjskMyK',
    coins: {
      lwt: { symbol: 'LWT', mint: 'Z7VPiaavgGe73ab7S9C6uEhT24WB8zGSXCL644p3HN7', decimals: 6, program: TOKEN_2022, maxWhole: 1_000_000 },
    },
    // Pages allowed to hear "a deposit was started" from the deposit tab.
    returnOrigins: ['https://play.pizote.press'],
  },
}

export function depositTarget(app: string, coin: string): { app: DepositApp; coin: DepositCoin } | null {
  const a = Object.prototype.hasOwnProperty.call(DEPOSIT_APPS, app) ? DEPOSIT_APPS[app] : null
  const c = a && Object.prototype.hasOwnProperty.call(a.coins, coin) ? a.coins[coin] : null
  return a && c ? { app: a, coin: c } : null
}

