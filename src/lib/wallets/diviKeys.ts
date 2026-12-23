/**
 * Divi keys from a 12 word recovery phrase, made in the user's own browser. Reusable: it knows nothing about this site.
 *
 * Same recipe as Divi's own wallet (Divi Core hdchain.cpp: BIP39, then m/44'/301'/0'/0/0), checked against the real
 * program, so the words or the private key also open the address there.
 */
import { secp256k1 } from '@noble/curves/secp256k1'
import { ripemd160 } from '@noble/hashes/legacy'
import { sha256 } from '@noble/hashes/sha2'
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils'
import { base64, createBase58check } from '@scure/base'
import { HDKey } from '@scure/bip32'
import { generateMnemonic, mnemonicToSeedSync, validateMnemonic } from '@scure/bip39'
import { wordlist } from '@scure/bip39/wordlists/english'

const PATH = "m/44'/301'/0'/0"
/** Version bytes from Divi Core's chainparams.cpp. */
const ADDRESS_BYTE = 30
const PRIVATE_KEY_BYTE = 212
const SIGNED_PREFIX = 'DarkNet Signed Message:\n'

const base58check = createBase58check(sha256)

export interface DiviKey {
  address: string
  /** The form Divi's wallet exports and imports. */
  privateKey: string
  /** Signs like Divi's own "sign message". */
  sign: (message: string) => string
}

export const newPhrase = (): string => generateMnemonic(wordlist, 128)

export function diviKey(phrase: string, index = 0): DiviKey {
  if (!validateMnemonic(phrase, wordlist)) throw new Error('Not a valid recovery phrase')
  const node = HDKey.fromMasterSeed(mnemonicToSeedSync(phrase)).derive(`${PATH}/${index}`)
  const secret = node.privateKey!
  return {
    address: base58check.encode(concatBytes(Uint8Array.of(ADDRESS_BYTE), ripemd160(sha256(node.publicKey!)))),
    privateKey: base58check.encode(concatBytes(Uint8Array.of(PRIVATE_KEY_BYTE), secret, Uint8Array.of(1))),
    sign(message) {
      const signature = secp256k1.sign(sha256(sha256(concatBytes(sized(SIGNED_PREFIX), sized(message)))), secret)
      // 27 + recovery number, + 4 because the public key is compressed.
      return base64.encode(concatBytes(Uint8Array.of(31 + signature.recovery), signature.toCompactRawBytes()))
    },
  }
}

/** Text with its length in front, the way Bitcoin-family coins hash it. */
function sized(text: string): Uint8Array {
  const bytes = utf8ToBytes(text)
  if (bytes.length > 0xffff) throw new Error('Message too long')
  const length = bytes.length < 253 ? [bytes.length] : [253, bytes.length & 255, bytes.length >> 8]
  return concatBytes(Uint8Array.from(length), bytes)
}
