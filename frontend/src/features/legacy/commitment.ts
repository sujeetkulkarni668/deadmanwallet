import { AbiCoder, id, keccak256 } from "ethers";

/** Must equal LegacyManager.COMMITMENT_TYPEHASH. The golden vector in shared/test-vectors pins both implementations. */
export const COMMITMENT_TYPEHASH = id(
  "DeadMansWalletLegacyCommitment(uint16 version,uint256 chainId,address registry,address vault,address owner,uint256 sequence,bytes32 manifestHash)",
);

export interface CommitmentFields {
  version?: number;
  chainId: bigint | number;
  registry: string;
  vault: string;
  owner: string;
  sequence: bigint | number;
  manifestHash: string;
}

/** Off-chain recomputation of LegacyManager's bound commitment (fixed-size abi.encode, never encodePacked). */
export function computeLegacyCommitment(f: CommitmentFields): string {
  return keccak256(
    AbiCoder.defaultAbiCoder().encode(
      ["bytes32", "uint16", "uint256", "address", "address", "address", "uint256", "bytes32"],
      [COMMITMENT_TYPEHASH, f.version ?? 1, f.chainId, f.registry, f.vault, f.owner, f.sequence, f.manifestHash],
    ),
  );
}

/** Hash of the exact encrypted-manifest bytes that were uploaded. This is what is committed on-chain (bound). */
export function manifestHashOf(encryptedManifest: Uint8Array): string {
  return keccak256(encryptedManifest);
}
