import { z } from "zod";
import { getAddress, isAddress } from "ethers";

/** A checksummed or lowercase address, normalised to lowercase. */
export const address = z
  .string()
  .refine((v) => isAddress(v), "not a valid address")
  .transform((v) => getAddress(v).toLowerCase());

export const bytes32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "must be 32 bytes of hex").transform((v) => v.toLowerCase());

export const verifyBody = z.object({
  message: z.string().min(1).max(4_000),
  signature: z.string().regex(/^0x[0-9a-fA-F]+$/, "signature must be hex").max(4_000),
});

export const labelBody = z.object({ label: z.string().trim().min(1).max(80).nullable() });

export const beneficiaryLabelsBody = z.object({
  labels: z
    .array(z.object({ address, displayName: z.string().trim().min(1).max(80) }))
    .max(10)
    .refine((rows) => new Set(rows.map((r) => r.address)).size === rows.length, "duplicate addresses"),
});

export const preferencesBody = z.object({
  enableReminders: z.boolean(),
  enableLifecycle: z.boolean(),
  enableClaims: z.boolean(),
});

export const emailBody = z.object({ email: z.string().trim().toLowerCase().email().max(254) });
export const confirmEmailBody = z.object({ token: z.string().min(16).max(200) });

export const legacyMetadataBody = z.object({
  sequence: z.number().int().min(1).max(1_000_000),
  manifestHash: bytes32,
  label: z.string().trim().min(1).max(80).optional(),
});

export const eventsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** Return events strictly before this block number (pagination). */
  before: z.coerce.bigint().optional(),
});

export const addressParam = z.object({ address });
