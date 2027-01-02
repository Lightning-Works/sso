/** Gum for people who only know us through a Telegram bot. Everyone has a starter wallet; the bot never holds a key. */
import type { GumSeries } from './series'

const WELCOME = 'welcome gum'
/** Someone with a LightningWorks account is that account everywhere; anyone else is their Telegram id. */
export const telegramPerson = (telegramId: string) => `telegram-${telegramId}`

/** What the bot shows: their wallet, their gum, and packs not opened yet. Nothing here can move or burn a gum; it only finishes minting the ones the bot gave. */
export async function botGum(series: GumSeries, telegramId: string, accountId: string | null) {
  const people = [...(accountId ? [accountId] : []), telegramPerson(telegramId)]
  const wallet = await series.starterWallet(people[0])
  // A gum they got before linking their account stays in the Telegram wallet, so both are read.
  const wallets = [wallet, ...(await Promise.all(people.slice(1).map((p) => series.starterWallet(p))))]
  const [info, persons, held] = await Promise.all([
    series.series(),
    Promise.all(people.map((p) => series.person(p))),
    Promise.all(wallets.map((w) => series.wallet(w, 1))),
  ])
  // The bot has nothing to decide before minting, so a gum it gave goes straight to the wallet.
  const fresh = persons[persons.length - 1].items.filter((i) => i.status === 'undecided')
  if (fresh.length) {
    await series.keep(people[people.length - 1], fresh.slice(0, 100).map((i) => i.number))
    fresh.forEach((i) => { i.status = 'minting' })
  }
  const live = held.flatMap((h) => h.items)
  const there = new Set(live.map((i) => i.number))
  const gums = [...persons.flatMap((p) => p.items).filter((i) => !there.has(i.number)), ...live]
  return {
    network: info.network, wallet, more: held.some((h) => h.more),
    gums: gums.map(({ number, tier, tierName, ultraRare, status }) => ({ number, tier, tierName, ultraRare, status })).sort((a, b) => b.tier - a.tier || a.number - b.number),
    waiting: persons.flatMap((p) => p.packs).filter((p) => p.status === 'held' || p.status === 'opening').reduce((n, p) => n + p.size, 0),
  }
}

/**
 * One gum per Telegram id, ever: the same ref always means the same gift.
 * TEST NETWORK ONLY. On the main network one id isn't one person, so a free gum there needs the limits in the plan first.
 */
export async function welcomeGum(series: GumSeries, telegramId: string): Promise<boolean> {
  if ((await series.series()).network !== 'devnet') return false
  const personId = telegramPerson(telegramId)
  const grant = await series.giveGum({ personId, count: 1, ref: `welcome-gum-${telegramId}`, reason: WELCOME })
  if (grant.status !== 'held') return false
  await series.open(personId, grant.grantId, await series.starterWallet(personId))
  return true
}
