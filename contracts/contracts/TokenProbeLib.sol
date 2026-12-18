// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {ProbeFailure} from "./VaultTypes.sol";

/// @title TokenProbeLib
/// @notice Reads an ERC-20 balance with strict validation so one hostile token cannot block `finalize()`.
/// @dev Behaviour (ARCHITECTURE R3-4, revision 3.1):
///        1. If the caller supplied too little gas the whole call REVERTS with `InsufficientGas`.
///           A token is never reported as failed because of the caller's gas limit.
///        2. No code at `token`        -> (false, 0, NO_CODE)
///        3. Call reverts or the callee uses its full gas cap -> (false, 0, CALL_FAILED)
///        4. Return data is not exactly 32 bytes (empty, short, long, return-data bomb) -> BAD_SIZE
///        5. Otherwise any 32-byte word is accepted as a uint256 balance (including 0 and type(uint256).max).
///      Return data is never copied beyond a 32-byte output buffer, so a return-data bomb costs the caller nothing.
///      This is a `staticcall`: the token cannot change state or reenter a state-changing function.
///
///      PROVISIONAL CONSTANTS: BALANCE_GAS_CAP and PROBE_GAS_MARGIN are NOT calibrated. They must be measured in
///      the developer's environment (Probe.t.sol measurement tests, then A48 and A52) before being declared final.
///      A cap that is too low would permanently mark an honest token FAILED, so do not treat these as final.
library TokenProbeLib {
    /// @notice PROVISIONAL gas forwarded to each `balanceOf` call.
    uint256 internal constant BALANCE_GAS_CAP = 100_000;

    /// @notice PROVISIONAL extra gas that must remain beyond the forwarded cap, covering cold-access costs and
    ///         the caller's bookkeeping for this token.
    uint256 internal constant PROBE_GAS_MARGIN = 30_000;

    /// @notice The caller did not provide enough gas for the callee to receive the full cap.
    error InsufficientGas();

    /// @notice Gas that must be available before a probe starts.
    /// @dev EIP-150: a CALL forwards at most 63/64 of the remaining gas. Requiring cap * 64 / 63 plus a margin
    ///      guarantees the callee can actually receive the full cap, so an out-of-gas inside the callee is the
    ///      token's own failure and not the caller's gas limit.
    function requiredGas() internal pure returns (uint256) {
        return (BALANCE_GAS_CAP * 64) / 63 + PROBE_GAS_MARGIN;
    }

    /// @notice Probes `token.balanceOf(account)`.
    /// @return ok True only if the call succeeded and returned exactly 32 bytes.
    /// @return balance The returned word when `ok`, otherwise 0.
    /// @return reason `NONE` when `ok`, otherwise why the probe failed.
    function probe(address token, address account)
        internal
        view
        returns (bool ok, uint256 balance, ProbeFailure reason)
    {
        if (gasleft() < requiredGas()) revert InsufficientGas();

        uint256 codeSize;
        assembly ("memory-safe") {
            codeSize := extcodesize(token)
        }
        if (codeSize == 0) return (false, 0, ProbeFailure.NO_CODE);

        uint256 cap = BALANCE_GAS_CAP;
        bool success;
        uint256 size;
        uint256 word;
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            // balanceOf(address) selector 0x70a08231, then the 32-byte address argument
            mstore(ptr, shl(224, 0x70a08231))
            mstore(add(ptr, 0x04), and(account, 0xffffffffffffffffffffffffffffffffffffffff))
            // Output buffer is scratch space 0x00..0x1f: at most 32 bytes are ever copied.
            success := staticcall(cap, token, ptr, 0x24, 0x00, 0x20)
            size := returndatasize()
            word := mload(0x00)
        }

        if (!success) return (false, 0, ProbeFailure.CALL_FAILED);
        if (size != 32) return (false, 0, ProbeFailure.BAD_SIZE);
        return (true, word, ProbeFailure.NONE);
    }
}
