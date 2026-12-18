// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Stage, Timings, Bounds} from "../VaultTypes.sol";
import {TimingLib} from "../TimingLib.sol";

/// @notice TEST-ONLY. Exposes TimingLib's internal functions as external calls so reverts can be asserted.
contract TimingLibHarness {
    function validate(Timings memory t, Bounds memory b) external pure {
        TimingLib.validate(t, b);
    }

    function stageAt(Timings memory t, uint64 lastCheckIn, uint64 quorumReachedAt, bool executed, uint256 nowTs)
        external
        pure
        returns (Stage)
    {
        return TimingLib.stageAt(t, lastCheckIn, quorumReachedAt, executed, nowTs);
    }
}
