// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {LegacyManager} from "../LegacyManager.sol";
import {IVaultFactory} from "../interfaces/IVaultFactory.sol";

/// @notice TEST-ONLY. Exposes the commitment formula with an explicit chain id and registry address, so tests can
///         check different chain contexts without redeploying on another network.
contract LegacyCommitmentHarness is LegacyManager {
    constructor(IVaultFactory factory_) LegacyManager(factory_) {}

    function computeFor(
        uint256 chainId,
        uint16 version,
        address registry,
        address vault,
        address vaultOwner,
        uint256 sequence,
        bytes32 manifestHash
    ) external pure returns (bytes32) {
        return _computeCommitment(chainId, version, registry, vault, vaultOwner, sequence, manifestHash);
    }
}
