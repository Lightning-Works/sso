/** Divi addresses made here: saving, listing, and opening them again with the password. Browser only. */
import { createClient } from '@/lib/supabase/client'
import { diviKey, type DiviKey } from './diviKeys'
import { linkWallet } from './linkWallet'
import { lock, unlock, type SecretBox } from './secretBox'

export async function myDiviWallets(): Promise<string[]> {
  const { data, error } = await createClient().from('divi_wallets').select('address').order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data.map((w) => w.address as string)
}

export async function nameDiviAddress(userId: string, address: string, name: string): Promise<void> {
  const { error } = await createClient().from('favorite_addresses')
    .upsert({ user_id: userId, chain: 'divi', address, label: name.trim() || null }, { onConflict: 'user_id,chain,address' })
  if (error) throw new Error(error.message)
}

export async function saveDiviWallet(userId: string, phrase: string, password: string, name: string): Promise<string> {
  const key = diviKey(phrase)
  const box = await lock(phrase, password, key.address)
  // Proves the box opens before anyone relies on it.
  if ((await unlock(box, password, key.address)) !== phrase) throw new Error("The wallet couldn't be locked. Please try again.")
  const { error } = await createClient().from('divi_wallets').insert({ address: key.address, box })
  // Pressing save twice is fine: it's the same address.
  if (error && error.code !== '23505') throw new Error("The wallet couldn't be saved. Please try again.")
  await nameDiviAddress(userId, key.address, name)
  // It works without this; linking only adds it to the account's connected wallets.
  await linkWallet('divi', 'divi', key.address, async (message) => key.sign(message)).catch((e) => console.error('Divi wallet not linked:', e))
  return key.address
}

/** Null when the password is wrong. */
export async function openDiviWallet(address: string, password: string): Promise<{ phrase: string; key: DiviKey } | null> {
  const { data, error } = await createClient().from('divi_wallets').select('box').eq('address', address).single()
  if (error) throw new Error("The wallet couldn't be loaded. Please try again.")
  const phrase = await unlock(data.box as SecretBox, password, address)
  if (!phrase) return null
  const key = diviKey(phrase)
  if (key.address !== address) throw new Error("This wallet doesn't match its address.")
  return { phrase, key }
}
