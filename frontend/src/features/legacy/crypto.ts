import { argon2id } from "hash-wasm";
import { bs, concat, fromBase64, randomBytes, toBase64, toHex, utf8 } from "./bytes";

/**
 * Digital Legacy cryptography (EXPERIMENTAL, planned scope of v1, see docs/SECURITY.md section 9).
 *
 * Everything here runs in the browser. Plaintext, passphrases and keys must never be sent to the backend, written to
 * localStorage / sessionStorage / IndexedDB, put in a URL, or logged. There is NO key release to beneficiaries and NO
 * PBKDF2 fallback: if Argon2id cannot run, the feature is unavailable.
 */

// ------------------------------------------------------------------ parameters

/** Parameters used for every NEW recovery kit. */
export const KDF_PARAMS = Object.freeze({
  id: "argon2id" as const,
  version: 19 as const, // Argon2 v1.3
  memoryKiB: 65_536, // 64 MiB
  iterations: 3,
  parallelism: 1,
  hashLength: 32,
});

/** A kit using weaker parameters than this is rejected when opened (downgrade protection). */
export const KDF_FLOOR = Object.freeze({ memoryKiB: 19_456, iterations: 2, parallelism: 1 });

/** Upper sanity bounds so a hostile kit cannot make the browser allocate gigabytes. */
export const KDF_CEILING = Object.freeze({ memoryKiB: 262_144, iterations: 10, parallelism: 4 });

export const MIN_PASSPHRASE_CODEPOINTS = 12;
export const GCM_NONCE_BYTES = 12;
export const SALT_BYTES = 16;
export const BLOB_VERSION = 1;

// ------------------------------------------------------------------ errors

export class PassphraseError extends Error {
  override name = "PassphraseError";
}
/** Argon2id could not run (for example the WebAssembly module failed to load). There is deliberately no fallback. */
export class KdfUnavailableError extends Error {
  override name = "KdfUnavailableError";
}
/** The kit or blob is malformed or violates policy (wrong version, weak parameters, wrong vault or chain). */
export class KitError extends Error {
  override name = "KitError";
}
/** Authenticated decryption failed: wrong passphrase, or the data or its header was altered. */
export class DecryptionError extends Error {
  override name = "DecryptionError";
}

// ------------------------------------------------------------------ passphrase and key derivation

/** NFKC-normalises and enforces the minimum length (counted in Unicode code points). */
export function normalizePassphrase(passphrase: string): string {
  const normalized = passphrase.normalize("NFKC");
  if (Array.from(normalized).length < MIN_PASSPHRASE_CODEPOINTS) {
    throw new PassphraseError(`The passphrase must be at least ${MIN_PASSPHRASE_CODEPOINTS} characters long.`);
  }
  return normalized;
}

export interface RawKdfInput {
  password: string;
  salt: Uint8Array;
  memoryKiB: number;
  iterations: number;
  parallelism: number;
  hashLength: number;
}
export type RawKdf = (input: RawKdfInput) => Promise<Uint8Array>;

/** The only key-derivation function in the product. Replaceable in tests; never replaceable by a weaker one at runtime. */
export const argon2idKdf: RawKdf = async (i) => {
  try {
    return await argon2id({
      password: i.password,
      salt: i.salt,
      parallelism: i.parallelism,
      iterations: i.iterations,
      memorySize: i.memoryKiB,
      hashLength: i.hashLength,
      outputType: "binary",
    });
  } catch (err) {
    throw new KdfUnavailableError(`Argon2id is unavailable in this browser: ${(err as Error).message}`);
  }
};

export function newSalt(): Uint8Array {
  return randomBytes(SALT_BYTES);
}

export function newNonce(): Uint8Array {
  return randomBytes(GCM_NONCE_BYTES);
}

/** Derives the key-encryption key as a NON-EXTRACTABLE AES-GCM key and wipes the raw derived bytes. */
export async function deriveKek(
  passphrase: string,
  salt: Uint8Array,
  params: { memoryKiB: number; iterations: number; parallelism: number },
  kdf: RawKdf = argon2idKdf,
): Promise<CryptoKey> {
  const password = normalizePassphrase(passphrase);
  const raw = await kdf({ password, salt, ...params, hashLength: KDF_PARAMS.hashLength });
  try {
    return await crypto.subtle.importKey("raw", bs(raw), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  } finally {
    raw.fill(0);
  }
}

// ------------------------------------------------------------------ AES-256-GCM

export async function aesGcmEncrypt(key: CryptoKey, plaintext: Uint8Array, aad: Uint8Array) {
  const nonce = newNonce();
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: bs(nonce), additionalData: bs(aad), tagLength: 128 }, key, bs(plaintext)));
  return { nonce, ciphertext: ct };
}

export async function aesGcmDecrypt(key: CryptoKey, nonce: Uint8Array, ciphertext: Uint8Array, aad: Uint8Array): Promise<Uint8Array> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bs(nonce), additionalData: bs(aad), tagLength: 128 }, key, bs(ciphertext)));
  } catch {
    throw new DecryptionError("Decryption failed: wrong passphrase, or the data was altered.");
  }
}

/** Blob layout: [version:1][nonce:12][ciphertext+tag]. */
export function packBlob(nonce: Uint8Array, ciphertext: Uint8Array): Uint8Array {
  return concat(new Uint8Array([BLOB_VERSION]), nonce, ciphertext);
}

export function unpackBlob(blob: Uint8Array): { nonce: Uint8Array; ciphertext: Uint8Array } {
  if (blob.length < 1 + GCM_NONCE_BYTES + 16) throw new KitError("Encrypted data is too short.");
  if (blob[0] !== BLOB_VERSION) throw new KitError(`Unsupported encrypted data version ${blob[0]}.`);
  return { nonce: blob.subarray(1, 1 + GCM_NONCE_BYTES), ciphertext: blob.subarray(1 + GCM_NONCE_BYTES) };
}

// ------------------------------------------------------------------ master key and sub-keys

export function newMasterKey(): Uint8Array {
  return randomBytes(32);
}

/** HKDF-SHA-256 sub-key per purpose, so no (key, nonce) pair is ever reused across documents. */
export async function deriveSubKey(masterKey: Uint8Array, info: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", bs(masterKey), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: bs(new Uint8Array(0)), info: bs(utf8(info)) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

const docInfo = (docId: string) => `dmw/legacy/v1/doc/${docId}`;
const docAad = (docId: string) => utf8(`dmw/v1/doc/${docId}`);
const MANIFEST_INFO = "dmw/legacy/v1/manifest";
const MANIFEST_AAD = utf8("dmw/v1/manifest");

export async function encryptDocument(masterKey: Uint8Array, docId: string, plaintext: Uint8Array): Promise<Uint8Array> {
  const key = await deriveSubKey(masterKey, docInfo(docId));
  const { nonce, ciphertext } = await aesGcmEncrypt(key, plaintext, docAad(docId));
  return packBlob(nonce, ciphertext);
}

export async function decryptDocument(masterKey: Uint8Array, docId: string, blob: Uint8Array): Promise<Uint8Array> {
  const key = await deriveSubKey(masterKey, docInfo(docId));
  const { nonce, ciphertext } = unpackBlob(blob);
  return aesGcmDecrypt(key, nonce, ciphertext, docAad(docId));
}

export async function encryptManifest(masterKey: Uint8Array, manifestJson: string): Promise<Uint8Array> {
  const key = await deriveSubKey(masterKey, MANIFEST_INFO);
  const { nonce, ciphertext } = await aesGcmEncrypt(key, utf8(manifestJson), MANIFEST_AAD);
  return packBlob(nonce, ciphertext);
}

export async function decryptManifest(masterKey: Uint8Array, blob: Uint8Array): Promise<Uint8Array> {
  const key = await deriveSubKey(masterKey, MANIFEST_INFO);
  const { nonce, ciphertext } = unpackBlob(blob);
  return aesGcmDecrypt(key, nonce, ciphertext, MANIFEST_AAD);
}

export function newDocId(): string {
  return toHex(randomBytes(16));
}

// ------------------------------------------------------------------ recovery kit

export interface KitKdfHeader {
  id: "argon2id";
  version: 19;
  m: number;
  t: number;
  p: number;
  salt: string; // base64
}

export interface RecoveryKit {
  magic: "DMWK";
  kitVersion: 1;
  kdf: KitKdfHeader;
  chainId: number;
  vault: string; // lowercase
  nonce: string; // base64
  ciphertext: string; // base64
}

export interface KitContents {
  masterKey: string; // base64, 32 bytes
  sequence: number;
  manifestHash: string; // 0x + 64 hex
  manifestCid: string;
}

/** The authenticated header: any change to it makes decryption fail. */
function headerAad(h: Pick<RecoveryKit, "magic" | "kitVersion" | "kdf" | "chainId" | "vault">): Uint8Array {
  return utf8(
    JSON.stringify({
      magic: h.magic,
      kitVersion: h.kitVersion,
      kdf: { id: h.kdf.id, version: h.kdf.version, m: h.kdf.m, t: h.kdf.t, p: h.kdf.p, salt: h.kdf.salt },
      chainId: h.chainId,
      vault: h.vault.toLowerCase(),
    }),
  );
}

export async function createKit(
  passphrase: string,
  binding: { chainId: number; vault: string },
  contents: KitContents,
  kdf: RawKdf = argon2idKdf,
): Promise<RecoveryKit> {
  const salt = newSalt();
  const header = {
    magic: "DMWK" as const,
    kitVersion: 1 as const,
    kdf: {
      id: "argon2id" as const,
      version: KDF_PARAMS.version,
      m: KDF_PARAMS.memoryKiB,
      t: KDF_PARAMS.iterations,
      p: KDF_PARAMS.parallelism,
      salt: toBase64(salt),
    },
    chainId: binding.chainId,
    vault: binding.vault.toLowerCase(),
  };
  const kek = await deriveKek(passphrase, salt, { memoryKiB: header.kdf.m, iterations: header.kdf.t, parallelism: header.kdf.p }, kdf);
  const { nonce, ciphertext } = await aesGcmEncrypt(kek, utf8(JSON.stringify(contents)), headerAad(header));
  return { ...header, nonce: toBase64(nonce), ciphertext: toBase64(ciphertext) };
}

/** Validates the header against policy BEFORE running the expensive KDF. */
export function validateKitHeader(kit: RecoveryKit, expected: { chainId: number; vault: string }): void {
  if (kit.magic !== "DMWK") throw new KitError("This is not a DeadMan's Wallet recovery kit.");
  if (kit.kitVersion !== 1) throw new KitError(`Unsupported recovery kit version ${String(kit.kitVersion)}.`);
  const k = kit.kdf;
  if (k?.id !== "argon2id" || k.version !== 19) throw new KitError("The recovery kit does not use Argon2id v1.3.");
  if (!Number.isInteger(k.m) || !Number.isInteger(k.t) || !Number.isInteger(k.p)) throw new KitError("Invalid key-derivation parameters.");
  if (k.m < KDF_FLOOR.memoryKiB || k.t < KDF_FLOOR.iterations || k.p < KDF_FLOOR.parallelism) {
    throw new KitError("The recovery kit uses weaker key-derivation parameters than this app allows. It may have been tampered with.");
  }
  if (k.m > KDF_CEILING.memoryKiB || k.t > KDF_CEILING.iterations || k.p > KDF_CEILING.parallelism) {
    throw new KitError("The recovery kit requests unreasonable key-derivation parameters.");
  }
  if (kit.chainId !== expected.chainId) throw new KitError("This recovery kit was made for a different network.");
  if (kit.vault.toLowerCase() !== expected.vault.toLowerCase()) throw new KitError("This recovery kit belongs to a different vault.");
  if (fromBase64(k.salt).length !== SALT_BYTES) throw new KitError("Invalid salt length.");
  if (fromBase64(kit.nonce).length !== GCM_NONCE_BYTES) throw new KitError("Invalid nonce length.");
}

export async function openKit(
  kit: RecoveryKit,
  passphrase: string,
  expected: { chainId: number; vault: string },
  kdf: RawKdf = argon2idKdf,
): Promise<KitContents> {
  validateKitHeader(kit, expected);
  const kek = await deriveKek(passphrase, fromBase64(kit.kdf.salt), { memoryKiB: kit.kdf.m, iterations: kit.kdf.t, parallelism: kit.kdf.p }, kdf);
  const plain = await aesGcmDecrypt(kek, fromBase64(kit.nonce), fromBase64(kit.ciphertext), headerAad(kit));
  try {
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as KitContents;
    if (typeof parsed.masterKey !== "string" || typeof parsed.manifestHash !== "string" || typeof parsed.manifestCid !== "string") throw new Error("shape");
    if (fromBase64(parsed.masterKey).length !== 32) throw new Error("key length");
    return parsed;
  } catch {
    throw new KitError("The recovery kit contents are malformed.");
  }
}

export function serializeKit(kit: RecoveryKit): string {
  return JSON.stringify(kit, null, 2);
}

export function parseKit(text: string): RecoveryKit {
  try {
    return JSON.parse(text) as RecoveryKit;
  } catch {
    throw new KitError("The file is not valid JSON.");
  }
}
