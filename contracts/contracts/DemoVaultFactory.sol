// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {SecurityProfile, Bounds} from "./VaultTypes.sol";
import {VaultFactoryBase} from "./VaultFactoryBase.sol";

/// @title DemoVaultFactory
/// @notice Demo profile with minute-scale timing floors so the whole lifecycle can be shown quickly.
///         5 minutes check-in interval, 1 minute warning, 2 minutes grace, 2 minutes challenge.
/// @dev The constructor reverts unless the chain id is 31337 (local) or 11155111 (Sepolia), so this weak
///      configuration cannot be deployed to a production network. The check runs while the base constructor's
///      arguments are evaluated, before any base-constructor work.
contract DemoVaultFactory is VaultFactoryBase {
    error UnsupportedChain(uint256 chainId);

    constructor(address[] memory supportedTokens_) VaultFactoryBase(_requireAllowedChain(supportedTokens_)) {}

    function securityProfile() public pure override returns (SecurityProfile) {
        return SecurityProfile.DEMO;
    }

    function bounds() public pure override returns (Bounds memory) {
        return Bounds({minInterval: 5 minutes, minWarning: 1 minutes, minGrace: 2 minutes, minChallenge: 2 minutes});
    }

    function _requireAllowedChain(address[] memory tokens) private view returns (address[] memory) {
        if (block.chainid != 31337 && block.chainid != 11155111) revert UnsupportedChain(block.chainid);
        return tokens;
    }
}
