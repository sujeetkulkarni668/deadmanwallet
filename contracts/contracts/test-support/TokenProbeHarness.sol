// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {ProbeFailure} from "../VaultTypes.sol";
import {TokenProbeLib} from "../TokenProbeLib.sol";

/// @notice TEST-ONLY. Exposes TokenProbeLib as external calls and measures its gas use.
contract TokenProbeHarness {
    function probe(address token, address account)
        external
        view
        returns (bool ok, uint256 balance, ProbeFailure reason)
    {
        return TokenProbeLib.probe(token, account);
    }

    /// @notice Gas used by one probe, including the library's own checks. Used for calibration measurements.
    function measure(address token, address account)
        external
        view
        returns (uint256 gasUsed, bool ok, uint256 balance, ProbeFailure reason)
    {
        uint256 start = gasleft();
        (ok, balance, reason) = TokenProbeLib.probe(token, account);
        gasUsed = start - gasleft();
    }
}
