import { describe, expect, it, vi } from "vitest";
import { argon2id } from "hash-wasm";
import { concat, fromBase64, toBase64, toHex, utf8 } from "./bytes";
import {
  DecryptionError,
  KDF_FLOOR,
  KDF_PARAMS,
  KdfUnavailableError,
  KitError,
  PassphraseError,
  aesGcmDecrypt,
  aesGcmEncrypt,
  createKit,
  decryptDocument,
  deriveKek,
  encryptDocument,
  newMasterKey,
  newNonce,
  newSalt,
  normalizePassphrase,
  openKit,
  parseKit,
  serializeKit,
  unpackBlob,
  type RawKdf,
  type RecoveryKit,
} from "./crypto";

/** Test-only fast KDF so most tests do not spend a second each on 64 MiB of Argon2id. Production always uses argon2idKdf. */
const fastKdf: RawKdf = async ({ password, salt }) => new Uint8Array(await crypto.subtle.digest("SHA-256", concat(utf8(password), salt) as BufferSource));

const PASS = "correct horse battery staple";
const VAULT = "0x1111111111111111111111111111111111111111";
const BIND = { chainId: 11155111, vault: VAULT };
const CONTENTS = { masterKey: toBase64(new Uint8Array(32).fill(7)), sequence: 1, manifestHash: "0x" + "ab".repeat(32), manifestCid: "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi" };

describe("K1: Argon2id parameters and implementation", () => {
  it("uses exactly the specified parameters for new kits", () => {
    expect(KDF_PARAMS).toMatchObject({ id: "argon2id", version: 19, memoryKiB: 65_536, iterations: 3, parallelism: 1, hashLength: 32 });
    expect(KDF_FLOOR).toEqual({ memoryKiB: 19_456, iterations: 2, parallelism: 1 });
  });

  // [UNVERIFIED VECTOR] password "password", salt "somesalt", t=2, m=65536 KiB, p=1, 32-byte output, Argon2id v1.3.
  // Transcribed from memory of the reference implementation's published example, NOT checked against its source.
  // If this one test fails, check the vector before suspecting the library. hash-wasm's options do not include the
  // associated-data input needed for the RFC 9106 section 5.3 vector, so that vector is not used here.
  it("[unverified vector] matches the Argon2id example from the reference implementation", async () => {
    const out = await argon2id({ password: "password", salt: utf8("somesalt"), parallelism: 1, iterations: 2, memorySize: 65_536, hashLength: 32, outputType: "hex" });
    expect(out).toBe("09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7");
  }, 60_000);

  it("derives different keys for different salts and passphrases, and the same key for the same inputs", async () => {
    const params = { memoryKiB: 19_456, iterations: 2, parallelism: 1 };
    const salt = newSalt();
    const a = await deriveKek(PASS, salt, params);
    const b = await deriveKek(PASS, salt, params);
    const otherSalt = await deriveKek(PASS, newSalt(), params);
    const otherPass = await deriveKek(PASS + "!", salt, params);

    const { nonce, ciphertext } = await aesGcmEncrypt(a, utf8("hello"), utf8("aad"));
    expect(new TextDecoder().decode(await aesGcmDecrypt(b, nonce, ciphertext, utf8("aad")))).toBe("hello");
    await expect(aesGcmDecrypt(otherSalt, nonce, ciphertext, utf8("aad"))).rejects.toBeInstanceOf(DecryptionError);
    await expect(aesGcmDecrypt(otherPass, nonce, ciphertext, utf8("aad"))).rejects.toBeInstanceOf(DecryptionError);
  }, 120_000);

  it("derived keys are not extractable", async () => {
    const key = await deriveKek(PASS, newSalt(), { memoryKiB: 19_456, iterations: 2, parallelism: 1 }, fastKdf);
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", key)).rejects.toBeTruthy();
  });
});

describe("passphrase policy", () => {
  it("requires at least 12 characters (counted as Unicode code points)", () => {
    expect(() => normalizePassphrase("short")).toThrow(PassphraseError);
    expect(() => normalizePassphrase("elevenchars")).toThrow(PassphraseError); // 11
    expect(normalizePassphrase("twelve chars")).toBe("twelve chars"); // 12
    expect(() => normalizePassphrase("🔑".repeat(11))).toThrow(PassphraseError);
    expect(normalizePassphrase("🔑".repeat(12))).toHaveLength(24); // 12 code points, 24 UTF-16 units
  });

  it("applies NFKC so visually identical passphrases derive the same key material", () => {
    expect(normalizePassphrase("ｆｕｌｌｗｉｄｔｈ１２３４")).toBe("fullwidth1234");
  });
});

describe("AES-256-GCM", () => {
  it("round-trips, and fails on a wrong key, altered ciphertext, altered nonce or altered AAD", async () => {
    const key = await deriveKek(PASS, newSalt(), { memoryKiB: 1, iterations: 1, parallelism: 1 }, fastKdf);
    const other = await deriveKek(PASS + "x", newSalt(), { memoryKiB: 1, iterations: 1, parallelism: 1 }, fastKdf);
    const aad = utf8("context");
    const { nonce, ciphertext } = await aesGcmEncrypt(key, utf8("secret"), aad);

    expect(new TextDecoder().decode(await aesGcmDecrypt(key, nonce, ciphertext, aad))).toBe("secret");
    await expect(aesGcmDecrypt(other, nonce, ciphertext, aad)).rejects.toBeInstanceOf(DecryptionError);

    const flipped = ciphertext.slice();
    flipped[0] = flipped[0]! ^ 1;
    await expect(aesGcmDecrypt(key, nonce, flipped, aad)).rejects.toBeInstanceOf(DecryptionError);

    const badNonce = nonce.slice();
    badNonce[0] = badNonce[0]! ^ 1;
    await expect(aesGcmDecrypt(key, badNonce, ciphertext, aad)).rejects.toBeInstanceOf(DecryptionError);
    await expect(aesGcmDecrypt(key, nonce, ciphertext, utf8("other context"))).rejects.toBeInstanceOf(DecryptionError);
  });

  it("uses a fresh random nonce every time (1,000 encryptions of the same plaintext)", async () => {
    const key = await deriveKek(PASS, newSalt(), { memoryKiB: 1, iterations: 1, parallelism: 1 }, fastKdf);
    const nonces = new Set<string>();
    const ciphertexts = new Set<string>();
    for (let i = 0; i < 1_000; i++) {
      const r = await aesGcmEncrypt(key, utf8("same plaintext"), utf8("aad"));
      nonces.add(toHex(r.nonce));
      ciphertexts.add(toHex(r.ciphertext));
    }
    expect(nonces.size).toBe(1_000);
    expect(ciphertexts.size).toBe(1_000);
  }, 60_000);

  it("generates unique salts and nonces of the right size", () => {
    const salts = new Set(Array.from({ length: 1_000 }, () => toHex(newSalt())));
    const nonces = new Set(Array.from({ length: 1_000 }, () => toHex(newNonce())));
    expect(salts.size).toBe(1_000);
    expect(nonces.size).toBe(1_000);
    expect(newSalt()).toHaveLength(16);
    expect(newNonce()).toHaveLength(12);
  });
});

describe("documents", () => {
  it("round-trips and binds each ciphertext to its document id and to the master key", async () => {
    const mk = newMasterKey();
    const blob = await encryptDocument(mk, "doc-1", utf8("my will"));
    expect(new TextDecoder().decode(await decryptDocument(mk, "doc-1", blob))).toBe("my will");
    await expect(decryptDocument(mk, "doc-2", blob)).rejects.toBeInstanceOf(DecryptionError);
    await expect(decryptDocument(newMasterKey(), "doc-1", blob)).rejects.toBeInstanceOf(DecryptionError);

    const tampered = blob.slice();
    tampered[tampered.length - 1] = tampered[tampered.length - 1]! ^ 1;
    await expect(decryptDocument(mk, "doc-1", tampered)).rejects.toBeInstanceOf(DecryptionError);
  });

  it("rejects truncated data and unknown blob versions", async () => {
    expect(() => unpackBlob(new Uint8Array(10))).toThrow(KitError);
    const mk = newMasterKey();
    const blob = await encryptDocument(mk, "d", utf8("x"));
    const wrongVersion = blob.slice();
    wrongVersion[0] = 9;
    expect(() => unpackBlob(wrongVersion)).toThrow(/version/);
  });
});

describe("K2-K6: recovery kit", () => {
  it("K2: round-trips with the real Argon2id parameters", async () => {
    const kit = await createKit(PASS, BIND, CONTENTS);
    expect(kit.kdf).toMatchObject({ id: "argon2id", version: 19, m: 65_536, t: 3, p: 1 });
    const opened = await openKit(parseKit(serializeKit(kit)), PASS, BIND);
    expect(opened).toEqual(CONTENTS);
  }, 120_000);

  it("K3: a wrong passphrase fails authentication", async () => {
    const kit = await createKit(PASS, BIND, CONTENTS, fastKdf);
    await expect(openKit(kit, "wrong passphrase here", BIND, fastKdf)).rejects.toBeInstanceOf(DecryptionError);
  });

  it("K4: altering any authenticated header field makes decryption fail", async () => {
    const kit = await createKit(PASS, BIND, CONTENTS, fastKdf);
    const variants: [string, RecoveryKit][] = [
      ["salt", { ...kit, kdf: { ...kit.kdf, salt: toBase64(newSalt()) } }],
      ["iterations", { ...kit, kdf: { ...kit.kdf, t: kit.kdf.t + 1 } }],
      ["memory", { ...kit, kdf: { ...kit.kdf, m: kit.kdf.m * 2 } }],
    ];
    for (const [name, v] of variants) await expect(openKit(v, PASS, BIND, fastKdf), name).rejects.toBeInstanceOf(DecryptionError);

    const ct = fromBase64(kit.ciphertext);
    ct[0] = ct[0]! ^ 1;
    await expect(openKit({ ...kit, ciphertext: toBase64(ct) }, PASS, BIND, fastKdf)).rejects.toBeInstanceOf(DecryptionError);
  });

  it("K5: weaker or absurd KDF parameters are rejected BEFORE any key derivation runs", async () => {
    const kit = await createKit(PASS, BIND, CONTENTS, fastKdf);
    const spy = vi.fn(fastKdf);
    const weak = { ...kit, kdf: { ...kit.kdf, m: 1_024 } };
    const fewRounds = { ...kit, kdf: { ...kit.kdf, t: 1 } };
    const huge = { ...kit, kdf: { ...kit.kdf, m: 4 * 1024 * 1024 } };
    for (const bad of [weak, fewRounds, huge]) await expect(openKit(bad, PASS, BIND, spy)).rejects.toBeInstanceOf(KitError);
    expect(spy).not.toHaveBeenCalled();
  });

  it("K6: refuses a kit for another vault or another chain, and foreign or future formats", async () => {
    const kit = await createKit(PASS, BIND, CONTENTS, fastKdf);
    await expect(openKit(kit, PASS, { ...BIND, vault: "0x2222222222222222222222222222222222222222" }, fastKdf)).rejects.toThrow(/different vault/);
    await expect(openKit(kit, PASS, { ...BIND, chainId: 1 }, fastKdf)).rejects.toThrow(/different network/);
    await expect(openKit({ ...kit, magic: "NOPE" } as unknown as RecoveryKit, PASS, BIND, fastKdf)).rejects.toThrow(/not a DeadMan/);
    await expect(openKit({ ...kit, kitVersion: 2 } as unknown as RecoveryKit, PASS, BIND, fastKdf)).rejects.toThrow(/version/);
  });

  it("matches the vault address case-insensitively", async () => {
    const kit = await createKit(PASS, { chainId: 1, vault: VAULT.toUpperCase().replace("0X", "0x") }, CONTENTS, fastKdf);
    await expect(openKit(kit, PASS, { chainId: 1, vault: VAULT }, fastKdf)).resolves.toEqual(CONTENTS);
  });

  it("enforces the passphrase policy when creating a kit", async () => {
    await expect(createKit("short", BIND, CONTENTS, fastKdf)).rejects.toBeInstanceOf(PassphraseError);
  });

  it("the serialized kit never contains the passphrase or the plaintext master key", async () => {
    const kit = await createKit(PASS, BIND, CONTENTS, fastKdf);
    const text = serializeKit(kit);
    expect(text).not.toContain(PASS);
    expect(text).not.toContain(CONTENTS.masterKey);
    expect(text).not.toContain(CONTENTS.manifestCid);
  });
});

describe("K9: no silent fallback", () => {
  it("fails closed if Argon2id is unavailable and never reaches for PBKDF2 or any other KDF", async () => {
    const deriveBits = vi.spyOn(crypto.subtle, "deriveBits");
    const deriveKey = vi.spyOn(crypto.subtle, "deriveKey");
    const broken: RawKdf = async () => {
      throw new KdfUnavailableError("wasm failed to load");
    };
    await expect(createKit(PASS, BIND, CONTENTS, broken)).rejects.toBeInstanceOf(KdfUnavailableError);
    await expect(openKit(await createKit(PASS, BIND, CONTENTS, fastKdf), PASS, BIND, broken)).rejects.toBeInstanceOf(KdfUnavailableError);
    expect(deriveBits).not.toHaveBeenCalled();
    expect(deriveKey).not.toHaveBeenCalled();
    deriveBits.mockRestore();
    deriveKey.mockRestore();
  });
});
