import express, { Router } from "express";
import type { ApiDeps } from "./deps.js";
import { asyncHandler, HttpError } from "../middleware/errors.js";
import { requireAuth, requireCsrf } from "../middleware/auth.js";

const CID_PATTERN = /^[A-Za-z0-9]{46,100}$/;
const MAX_CIPHERTEXT_BYTES = 4 * 1024 * 1024; // Fits safely inside Vercel's 4.5 MB serverless payload limit

async function extractCiphertext(contentType: string | undefined, rawBody: Buffer): Promise<Uint8Array> {
  if (contentType?.includes("multipart/form-data")) {
    const req = new Request("http://localhost/upload", {
      method: "POST",
      headers: { "content-type": contentType },
      body: new Uint8Array(rawBody),
    });
    const form = await req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") {
      throw new HttpError(400, "missing_file", "Multipart upload must include a 'file' field");
    }
    return new Uint8Array(await file.arrayBuffer());
  }
  return new Uint8Array(rawBody);
}

/**
 * Ciphertext-only IPFS proxy. Keeps pinning credentials (PINATA_JWT) strictly on the server while
 * preserving client-side Argon2id + AES-256-GCM encryption in the browser.
 */
export function ipfsRoutes(d: ApiDeps): Router {
  const r = Router();

  r.post(
    "/api/v0/add",
    requireAuth,
    requireCsrf,
    express.raw({ type: "*/*", limit: "4500kb" }),
    asyncHandler(async (req, res) => {
      const rawBody = req.body as Buffer | undefined;
      if (!rawBody || rawBody.length === 0) throw new HttpError(400, "empty_body", "No ciphertext payload provided");

      const bytes = await extractCiphertext(req.headers["content-type"], rawBody);
      if (bytes.length === 0) throw new HttpError(400, "empty_body", "Ciphertext payload is empty");
      if (bytes.length > MAX_CIPHERTEXT_BYTES) throw new HttpError(413, "payload_too_large", "Ciphertext exceeds 4 MB limit");

      if (d.env.PINATA_JWT) {
        const form = new FormData();
        form.append("file", new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }), "ciphertext.bin");
        const up = await fetch("https://api.pinata.cloud/pinning/pinFileToIPFS", {
          method: "POST",
          headers: { Authorization: `Bearer ${d.env.PINATA_JWT}` },
          body: form,
        });
        if (!up.ok) {
          const text = await up.text().catch(() => "");
          d.log.error({ status: up.status, text }, "Pinata upload failed");
          throw new HttpError(502, "ipfs_upload_failed", "Failed to pin ciphertext to IPFS");
        }
        const json = (await up.json()) as { IpfsHash?: string };
        if (!json.IpfsHash || !CID_PATTERN.test(json.IpfsHash)) {
          throw new HttpError(502, "ipfs_bad_response", "Pinata returned an invalid CID");
        }
        res.json({ Hash: json.IpfsHash });
        return;
      }

      if (d.env.IPFS_API_URL) {
        const form = new FormData();
        form.append("file", new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" }), "ciphertext.bin");
        const up = await fetch(`${d.env.IPFS_API_URL.replace(/\/$/, "")}/api/v0/add?cid-version=1&pin=true`, {
          method: "POST",
          body: form,
        });
        if (!up.ok) throw new HttpError(502, "ipfs_upload_failed", "Failed to upload ciphertext to IPFS node");
        const json = (await up.json()) as { Hash?: string };
        if (!json.Hash || !CID_PATTERN.test(json.Hash)) {
          throw new HttpError(502, "ipfs_bad_response", "IPFS node returned an invalid CID");
        }
        res.json({ Hash: json.Hash });
        return;
      }

      throw new HttpError(503, "ipfs_unconfigured", "No IPFS pinning provider configured on the server");
    }),
  );

  r.get(
    "/ipfs/:cid",
    asyncHandler(async (req, res) => {
      const cid = String(req.params.cid ?? "");
      if (!CID_PATTERN.test(cid)) throw new HttpError(400, "invalid_cid", "Invalid IPFS CID");

      const gw = d.env.IPFS_GATEWAY_URL.replace(/\/$/, "");
      const upstream = await fetch(`${gw}/ipfs/${cid}`);
      if (!upstream.ok) throw new HttpError(upstream.status === 404 ? 404 : 502, "ipfs_fetch_failed", "Could not retrieve CID from IPFS gateway");
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader("content-type", "application/octet-stream");
      res.setHeader("cache-control", "public, max-age=31536000, immutable");
      res.send(buf);
    }),
  );

  return r;
}
