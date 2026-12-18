// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Stage, SecurityProfile, Bounds, Timings} from "../VaultTypes.sol";

/// @notice The parts of a vault that factories and the legacy registry rely on.
interface IInheritanceVault {
    /// @notice One-shot initializer, called by the factory in the same transaction that creates the clone.
    function initialize(address owner_, SecurityProfile profile_, Bounds memory bounds_, Timings memory timings_)
        external;

    function owner() external view returns (address);

    function executed() external view returns (bool);

    function stage() external view returns (Stage);
}
