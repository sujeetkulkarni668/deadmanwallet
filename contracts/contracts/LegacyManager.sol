// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {IVaultFactory} from "./interfaces/IVaultFactory.sol";
import {IInheritanceVault} from "./interfaces/IInheritanceVault.sol";

/// @title LegacyManager
/// @notice Registry of BOUND commitments to encrypted Digital Legacy manifests. EXPERIMENTAL.
/// @dev WHAT IS STORED: only a domain-separated commitment hash per (vault, sequence). It stores no IPFS CIDs, no
///      keys, no plaintext, no recovery-kit data, no beneficiary links and no key-release flag. The manifest hash
///      itself is neither stored nor emitted.
///
///      commitment = keccak256(abi.encode(
///          COMMITMENT_TYPEHASH, version, chainId, registry, vault, owner, sequence, manifestHash))
///
///      Fixed-size types and `abi.encode` (never `abi.encodePacked`) avoid encoding ambiguity. Binding to chain id,
///      this registry's address, the vault, the owner, a per-vault sequence and a version prevents replay across
///      chains, registries and vaults, and makes ordering unambiguous.
///
///      WHAT A COMMITMENT PROVES: only that this vault's owner committed this ciphertext manifest at this sequence
///      under this domain. It proves nothing about content authenticity, confidentiality or availability.
///      There is NO key release in this version. Chain data is public, so nothing here provides confidentiality.
contract LegacyManager {
    uint16 public constant VERSION = 1;

    bytes32 public constant COMMITMENT_TYPEHASH = keccak256(
        "DeadMansWalletLegacyCommitment(uint16 version,uint256 chainId,address registry,address vault,address owner,uint256 sequence,bytes32 manifestHash)"
    );

    /// @notice The factory whose vaults may register commitments here.
    IVaultFactory public immutable factory;

    mapping(address => uint256) public latestSequence;
    mapping(address => mapping(uint256 => bytes32)) public commitments;

    event LegacyCommitted(
        address indexed vault, address indexed owner, uint256 indexed sequence, uint16 version, bytes32 commitment
    );

    error ZeroManifestHash();
    error UnknownVault(address vault);
    error NotVaultOwner();
    error VaultExecuted();

    constructor(IVaultFactory factory_) {
        factory = factory_;
    }

    /// @notice Registers a new commitment for `vault`. Only the vault's owner, only for vaults this factory created,
    ///         only while the vault is not executed. The sequence increases by exactly one.
    function commit(address vault, bytes32 manifestHash) external returns (uint256 sequence, bytes32 commitment) {
        if (manifestHash == bytes32(0)) revert ZeroManifestHash();
        if (!factory.isVault(vault)) revert UnknownVault(vault);

        IInheritanceVault v = IInheritanceVault(vault);
        address vaultOwner = v.owner();
        if (msg.sender != vaultOwner) revert NotVaultOwner();
        if (v.executed()) revert VaultExecuted();

        sequence = latestSequence[vault] + 1;
        commitment = _computeCommitment(block.chainid, VERSION, address(this), vault, vaultOwner, sequence, manifestHash);

        latestSequence[vault] = sequence;
        commitments[vault][sequence] = commitment;
        emit LegacyCommitted(vault, vaultOwner, sequence, VERSION, commitment);
    }

    /// @notice Recomputes a commitment for this chain and this registry.
    function computeCommitment(uint16 version, address vault, address vaultOwner, uint256 sequence, bytes32 manifestHash)
        external
        view
        returns (bytes32)
    {
        return _computeCommitment(block.chainid, version, address(this), vault, vaultOwner, sequence, manifestHash);
    }

    /// @notice True if `manifestHash` under `version` matches the stored commitment for (vault, sequence).
    function verify(address vault, uint256 sequence, uint16 version, bytes32 manifestHash) external view returns (bool) {
        bytes32 stored = commitments[vault][sequence];
        if (stored == bytes32(0)) return false;
        if (!factory.isVault(vault)) return false;
        bytes32 expected = _computeCommitment(
            block.chainid, version, address(this), vault, IInheritanceVault(vault).owner(), sequence, manifestHash
        );
        return stored == expected;
    }

    function _computeCommitment(
        uint256 chainId,
        uint16 version,
        address registry,
        address vault,
        address vaultOwner,
        uint256 sequence,
        bytes32 manifestHash
    ) internal pure returns (bytes32) {
        return keccak256(
            abi.encode(COMMITMENT_TYPEHASH, version, chainId, registry, vault, vaultOwner, sequence, manifestHash)
        );
    }
}
