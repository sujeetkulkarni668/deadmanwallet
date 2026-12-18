import { keccak256 } from "ethers";
import { fromBase64, fromUtf8, toBase64 } from "./bytes";
import {
  PassphraseError,
  createKit,
  decryptDocument,
  decryptManifest,
  encryptDocument,
  encryptManifest,
  newDocId,
  newMasterKey,
  normalizePassphrase,
  openKit,
  type KitContents,
  type RawKdf,
  type RecoveryKit,
} from "./crypto";
import type { IpfsClient } from "./ipfs";

export const MAX_FILES = 20;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface LegacyFile {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

export interface ManifestDoc {
  id: string;
  name: string;
  mime: string;
  size: number;
  cid: string;
  addedAt: string;
}

export interface Manifest {
  version: 1;
  docs: ManifestDoc[];
}

/** Encrypted and uploaded, not yet committed on-chain and not yet protected by a kit. Holds the master key in memory. */
export interface PreparedBundle {
  masterKey: Uint8Array;
  manifestBytes: Uint8Array;
  manifestHash: string;
  manifestCid: string;
  docs: ManifestDoc[];
}

/**
 * Step 1: encrypt every file with its own sub-key, upload the ciphertext, then encrypt and upload the manifest.
 * The manifest (document names, sizes and CIDs) is encrypted too, so nothing about the documents is public except
 * ciphertext sizes. The passphrase is checked first so a bad passphrase fails before anything is uploaded.
 */
export async function prepareBundle(files: LegacyFile[], passphrase: string, ipfs: IpfsClient, now = new Date()): Promise<PreparedBundle> {
  normalizePassphrase(passphrase); // fail early; throws PassphraseError
  if (files.length === 0) throw new Error("Add at least one document or note.");
  if (files.length > MAX_FILES) throw new Error(`At most ${MAX_FILES} items per bundle.`);
  for (const f of files) if (f.bytes.length > MAX_FILE_BYTES) throw new Error(`"${f.name}" is larger than ${MAX_FILE_BYTES / 1024 / 1024} MiB.`);

  const masterKey = newMasterKey();
  const docs: ManifestDoc[] = [];
  for (const f of files) {
    const id = newDocId();
    const blob = await encryptDocument(masterKey, id, f.bytes);
    const cid = await ipfs.add(blob);
    docs.push({ id, name: f.name, mime: f.mime, size: f.bytes.length, cid, addedAt: now.toISOString() });
  }

  const manifest: Manifest = { version: 1, docs };
  const manifestBytes = await encryptManifest(masterKey, JSON.stringify(manifest));
  const manifestCid = await ipfs.add(manifestBytes);
  return { masterKey, manifestBytes, manifestHash: keccak256(manifestBytes), manifestCid, docs };
}

/**
 * Step 3 (after the commitment transaction has been mined and its sequence is known): protect the master key and
 * manifest pointer in a passphrase-encrypted recovery kit, then wipe the in-memory master key.
 */
export async function buildRecoveryKit(
  prepared: PreparedBundle,
  passphrase: string,
  ctx: { chainId: number; vault: string; sequence: number },
  kdf?: RawKdf,
): Promise<RecoveryKit> {
  const contents: KitContents = {
    masterKey: toBase64(prepared.masterKey),
    sequence: ctx.sequence,
    manifestHash: prepared.manifestHash,
    manifestCid: prepared.manifestCid,
  };
  try {
    return await createKit(passphrase, { chainId: ctx.chainId, vault: ctx.vault }, contents, kdf);
  } finally {
    prepared.masterKey.fill(0);
  }
}

/** Opens a kit, downloads the encrypted manifest and returns the decrypted list of documents. */
export async function openBundle(kit: RecoveryKit, passphrase: string, expected: { chainId: number; vault: string }, ipfs: IpfsClient, kdf?: RawKdf) {
  const contents = await openKit(kit, passphrase, expected, kdf);
  const masterKey = fromBase64(contents.masterKey);
  const encrypted = await ipfs.cat(contents.manifestCid);
  if (keccak256(encrypted).toLowerCase() !== contents.manifestHash.toLowerCase()) {
    throw new Error("The downloaded manifest does not match the committed hash.");
  }
  const manifest = JSON.parse(fromUtf8(await decryptManifest(masterKey, encrypted))) as Manifest;
  return { contents, masterKey, manifest };
}

export async function downloadDocument(masterKey: Uint8Array, doc: ManifestDoc, ipfs: IpfsClient): Promise<Uint8Array> {
  return decryptDocument(masterKey, doc.id, await ipfs.cat(doc.cid));
}

export { PassphraseError };
