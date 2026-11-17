/**
 * Building blocks of the password vault. Only standard pieces from
 * node:crypto, nothing invented (docs/SIFRE-YONETICISI.md):
 *
 * - scrypt turns the master password (or the recovery code) into a key; it is
 *   slow on purpose, so guessing costs every attacker time and memory.
 * - AES-256-GCM encrypts; its tag also tells when a key is wrong or a stored
 *   blob was changed. `aad` binds a blob to its place (a credential's site),
 *   so blobs cannot be swapped between rows.
 * - X25519 + HKDF "sealed boxes": new passwords can be added while the vault
 *   is locked (with its public key) but only read after unlocking.
 */
import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  scrypt,
  type KeyObject
} from 'node:crypto'

export interface KdfParams {
  /** CPU/memory cost (power of two). */
  N: number
  r: number
  p: number
}

/**
 * 2^17 x 8 x 128 bytes = 128 MiB, about 0.8 s per try (measured 2026-11-17
 * on the owner's computer: see SUREC). Stored with the vault, so it can grow later.
 */
export const DEFAULT_KDF: KdfParams = { N: 2 ** 17, r: 8, p: 1 }

/** Keys are 256 bits. */
export const KEY_BYTES = 32
const IV_BYTES = 12
const TAG_BYTES = 16
/** First byte of every encrypted blob: the format, for later changes. */
const BLOB_FORMAT = 1
const SEAL_INFO = 'teneke-vault-seal-v1'

/** The master password / recovery code as a key (async: runs off the main thread). */
export function deriveKey(secret: string, salt: Buffer, params: KdfParams): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      Buffer.from(secret.normalize('NFC'), 'utf8'),
      salt,
      KEY_BYTES,
      { N: params.N, r: params.r, p: params.p, maxmem: 256 * params.N * params.r + 1024 * 1024 },
      (error, key) => {
        if (error) reject(error)
        else resolve(key)
      }
    )
  })
}

export function randomKey(): Buffer {
  return randomBytes(KEY_BYTES)
}

export function randomSalt(): Buffer {
  return randomBytes(16)
}

/** format(1) | iv(12) | tag(16) | ciphertext */
export function encrypt(key: Buffer, plaintext: Buffer, aad: string): Buffer {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()])
  return Buffer.concat([Buffer.from([BLOB_FORMAT]), iv, cipher.getAuthTag(), body])
}

/** null when the key is wrong, the blob was changed or `aad` does not match. */
export function decrypt(key: Buffer, blob: Buffer, aad: string): Buffer | null {
  if (blob.length < 1 + IV_BYTES + TAG_BYTES || blob[0] !== BLOB_FORMAT) return null
  try {
    const iv = blob.subarray(1, 1 + IV_BYTES)
    const tag = blob.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES)
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(Buffer.from(aad, 'utf8'))
    decipher.setAuthTag(tag)
    return Buffer.concat([
      decipher.update(blob.subarray(1 + IV_BYTES + TAG_BYTES)),
      decipher.final()
    ])
  } catch {
    return null
  }
}

/** A new X25519 key pair: public (SPKI DER) and private (PKCS#8 DER). */
export function newSealKeys(): { publicKey: Buffer; privateKey: Buffer } {
  const { publicKey, privateKey } = generateKeyPairSync('x25519')
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'der' }),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'der' })
  }
}

function sealKey(shared: Buffer, ephemeralPublic: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', shared, ephemeralPublic, SEAL_INFO, KEY_BYTES))
}

/** Encrypts for the holder of the private key: ephemeral public (44) | blob. */
export function seal(publicKeyDer: Buffer, plaintext: Buffer, aad: string): Buffer {
  const recipient = createPublicKey({ key: publicKeyDer, format: 'der', type: 'spki' })
  const ephemeral = generateKeyPairSync('x25519')
  const ephemeralPublic = ephemeral.publicKey.export({ type: 'spki', format: 'der' })
  const shared = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: recipient })
  return Buffer.concat([ephemeralPublic, encrypt(sealKey(shared, ephemeralPublic), plaintext, aad)])
}

const SPKI_X25519_BYTES = 44

export function openSealed(privateKey: KeyObject, sealed: Buffer, aad: string): Buffer | null {
  if (sealed.length <= SPKI_X25519_BYTES) return null
  try {
    const ephemeralPublic = sealed.subarray(0, SPKI_X25519_BYTES)
    const shared = diffieHellman({
      privateKey,
      publicKey: createPublicKey({ key: ephemeralPublic, format: 'der', type: 'spki' })
    })
    return decrypt(sealKey(shared, ephemeralPublic), sealed.subarray(SPKI_X25519_BYTES), aad)
  } catch {
    return null
  }
}

export function privateKeyFrom(der: Buffer): KeyObject {
  return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })
}

/** Crockford's base32: no I, L, O, U (easy to read back from paper). */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** A new recovery code: 130 random bits, "XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX". */
export function newRecoveryCode(): string {
  const bytes = randomBytes(17)
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5 && out.length < 26) {
      out += CODE_ALPHABET.charAt((value >>> (bits - 5)) & 31)
      bits -= 5
    }
    value &= (1 << bits) - 1
  }
  return out.match(/.{1,4}/g)?.join('-') ?? out
}

/**
 * A typed recovery code in its stored form: upper case, no dashes or spaces,
 * look-alike letters read as digits (O -> 0, I/L -> 1). null when it cannot
 * be a code.
 */
export function normalizeRecoveryCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (code.length !== 26) return null
  for (const char of code) if (!CODE_ALPHABET.includes(char)) return null
  return code
}
