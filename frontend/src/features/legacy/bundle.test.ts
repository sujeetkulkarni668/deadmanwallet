import { afterEach, describe, expect, it, vi } from "vitest";
import { concat, fromBase64, toBase64, utf8 } from "./bytes";
import { MAX_FILES, buildRecoveryKit, downloadDocument, openBundle, prepareBundle, type LegacyFile } from "./bundle";
import { DecryptionError, PassphraseError, serializeKit, type RawKdf } from "./crypto";
import type { IpfsClient } from "./ipfs";

const fastKdf: RawKdf = async ({ password, salt }) => new Uint8Array(await crypto.subtle.digest("SHA-256", concat(utf8(password), salt) as BufferSource));
const PASS = "a long enough passphrase";
const BIND = { chainId: 11155111, vault: "0x1111111111111111111111111111111111111111" };

/** In-memory IPFS that records exactly which bytes were "uploaded". */
function memoryIpfs() {
  const store = new Map<string, Uint8Array>();
  const uploads: Uint8Array[] = [];
  let n = 0;
  const client: IpfsClient = {
    async add(bytes) {
      const cid = `bafy${String(++n).padStart(50, "0")}`;
      store.set(cid, bytes.slice());
      uploads.push(bytes.slice());
      return cid;
    },
    async cat(cid) {
      const b = store.get(cid);
      if (!b) throw new Error("not found");
      return b.slice();
    },
  };
  return { client, store, uploads };
}

const latin1 = (b: Uint8Array) => Array.from(b, (x) => String.fromCharCode(x)).join("");
afterEach(() => vi.unstubAllGlobals());

describe("legacy bundle flow", () => {
  const files: LegacyFile[] = [
    { name: "letter.txt", mime: "text/plain", bytes: utf8("Dear family, the safe code is in the green book.") },
    { name: "keys.bin", mime: "application/octet-stream", bytes: new Uint8Array([0, 1, 2, 3, 250, 251, 252]) },
  ];

  it("encrypts, uploads, commits a hash, builds a kit and decrypts everything back", async () => {
    const { client, uploads } = memoryIpfs();
    const prepared = await prepareBundle(files, PASS, client);
    expect(uploads).toHaveLength(3); // two documents and the manifest
    expect(prepared.manifestHash).toMatch(/^0x[0-9a-f]{64}$/);

    const kit = await buildRecoveryKit(prepared, PASS, { ...BIND, sequence: 1 }, fastKdf);
    expect(prepared.masterKey.every((b) => b === 0)).toBe(true); // wiped after the kit was built

    const opened = await openBundle(kit, PASS, BIND, client, fastKdf);
    expect(opened.manifest.docs.map((d) => d.name)).toEqual(["letter.txt", "keys.bin"]);
    const letter = await downloadDocument(opened.masterKey, opened.manifest.docs[0]!, client);
    expect(new TextDecoder().decode(letter)).toContain("green book");
    const bin = await downloadDocument(opened.masterKey, opened.manifest.docs[1]!, client);
    expect(Array.from(bin)).toEqual([0, 1, 2, 3, 250, 251, 252]);
  });

  it("rejects a bad passphrase before anything is uploaded", async () => {
    const { client, uploads } = memoryIpfs();
    await expect(prepareBundle(files, "short", client)).rejects.toBeInstanceOf(PassphraseError);
    expect(uploads).toHaveLength(0);
  });

  it("rejects empty bundles and too many items", async () => {
    const { client } = memoryIpfs();
    await expect(prepareBundle([], PASS, client)).rejects.toThrow(/at least one/);
    const many = Array.from({ length: MAX_FILES + 1 }, (_, i) => ({ name: `${i}`, mime: "text/plain", bytes: utf8("x") }));
    await expect(prepareBundle(many, PASS, client)).rejects.toThrow(/At most/);
  });

  it("detects a manifest that does not match the committed hash (substituted ciphertext)", async () => {
    const { client, store } = memoryIpfs();
    const prepared = await prepareBundle(files, PASS, client);
    const cid = prepared.manifestCid;
    const kit = await buildRecoveryKit(prepared, PASS, { ...BIND, sequence: 1 }, fastKdf);
    const swapped = store.get(cid)!.slice();
    swapped[swapped.length - 1] = swapped[swapped.length - 1]! ^ 1;
    store.set(cid, swapped);
    await expect(openBundle(kit, PASS, BIND, client, fastKdf)).rejects.toThrow(/does not match the committed hash/);
  });

  it("detects tampered document ciphertext", async () => {
    const { client, store } = memoryIpfs();
    const prepared = await prepareBundle(files, PASS, client);
    const kit = await buildRecoveryKit(prepared, PASS, { ...BIND, sequence: 1 }, fastKdf);
    const opened = await openBundle(kit, PASS, BIND, client, fastKdf);
    const doc = opened.manifest.docs[0]!;
    const bad = store.get(doc.cid)!.slice();
    bad[20] = bad[20]! ^ 1;
    store.set(doc.cid, bad);
    await expect(downloadDocument(opened.masterKey, doc, client)).rejects.toBeInstanceOf(DecryptionError);
  });

  it("two bundles of the same files produce different ciphertext (fresh keys and nonces)", async () => {
    const a = await prepareBundle(files, PASS, memoryIpfs().client);
    const b = await prepareBundle(files, PASS, memoryIpfs().client);
    expect(a.manifestHash).not.toBe(b.manifestHash);
  });
});

describe("K8: nothing sensitive leaves the browser or is persisted", () => {
  const CANARY_TEXT = "CANARY-PLAINTEXT-7f3a9c1e-do-not-leak";
  const CANARY_PASS = "CANARY passphrase 9b2d41";

  it("only ciphertext reaches IPFS; no plaintext, passphrase or key is fetched, stored or placed in the kit", async () => {
    const fetchSpy = vi.fn(async () => new Response("{}"));
    const writes: string[] = [];
    const storageStub = { setItem: (k: string, v: string) => writes.push(`${k}=${v}`), getItem: () => null, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 };
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubGlobal("localStorage", storageStub);
    vi.stubGlobal("sessionStorage", storageStub);
    const consoleSpies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));

    const { client, uploads } = memoryIpfs();
    const prepared = await prepareBundle([{ name: "secret.txt", mime: "text/plain", bytes: utf8(CANARY_TEXT) }], CANARY_PASS, client);
    const keyB64 = toBase64(prepared.masterKey);
    const keyBytes = latin1(prepared.masterKey);
    const kit = await buildRecoveryKit(prepared, CANARY_PASS, { ...BIND, sequence: 1 }, fastKdf);

    for (const u of uploads) {
      const text = latin1(u);
      expect(text).not.toContain(CANARY_TEXT);
      expect(text).not.toContain(CANARY_PASS);
      expect(text).not.toContain("secret.txt"); // even the file name is inside the encrypted manifest
      expect(text).not.toContain(keyBytes);
    }
    const kitText = serializeKit(kit);
    expect(kitText).not.toContain(CANARY_TEXT);
    expect(kitText).not.toContain(CANARY_PASS);
    expect(kitText).not.toContain(keyB64);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
    for (const spy of consoleSpies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain("CANARY");
      spy.mockRestore();
    }
    expect(fromBase64(toBase64(prepared.masterKey))).toHaveLength(32);
  });
});
