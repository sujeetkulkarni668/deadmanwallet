// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {SecurityProfile, Bounds} from "./VaultTypes.sol";
import {VaultFactoryBase} from "./VaultFactoryBase.sol";

/// @title ProductionVaultFactory
/// @notice Production profile. Timing floors are compile-time constants, never constructor arguments or
///         environment values: 30 days check-in interval, 3 days warning, 14 days grace, 7 days challenge.
/// @dev Deployable on any chain that supports the Cancun EVM target. Being the PRODUCTION profile on a testnet
///      does not make a vault audited or production-ready.
contract ProductionVaultFactory is VaultFactoryBase {
    constructor(address[] memory supportedTokens_) VaultFactoryBase(supportedTokens_) {}

    function securityProfile() public pure override returns (SecurityProfile) {
        return SecurityProfile.PRODUCTION;
    }

    function bounds() public pure override returns (Bounds memory) {
        return Bounds({minInterval: 30 days, minWarning: 3 days, minGrace: 14 days, minChallenge: 7 days});
    }
}
