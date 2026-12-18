// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {SecurityProfile, Bounds, Timings} from "../VaultTypes.sol";

/// @notice The parts of a factory that vaults and the legacy registry rely on.
interface IVaultFactory {
    /// @notice Clones, initializes and registers a vault owned by `msg.sender`, atomically.
    function createVault(Timings calldata timings) external returns (address vault);

    /// @notice True only for clones this factory created and initialized.
    function isVault(address vault) external view returns (bool);

    /// @notice True if `token` is in this factory's immutable curated list.
    function isSupportedToken(address token) external view returns (bool);

    function implementation() external view returns (address);

    function securityProfile() external view returns (SecurityProfile);

    function bounds() external view returns (Bounds memory);
}
