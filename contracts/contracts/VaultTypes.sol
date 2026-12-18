// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @title Shared types for DeadMan's Wallet.
/// @notice File-level declarations only: no state, no logic, nothing to deploy.
/// @dev Enum zero values are deliberately safe. An uninitialized contract (the locked implementation,
///      or any storage that was never written) must never read as a valid profile or token status.

/// @notice Inheritance lifecycle. Derived from stored timestamps and flags, never pushed by a keeper.
enum Stage {
    ACTIVE,
    WARNING,
    GRACE_PERIOD,
    GUARDIAN_REVIEW,
    FINAL_CHALLENGE,
    CLAIMABLE,
    EXECUTED
}

/// @notice Which factory profile created a vault. `UNSET` (zero) is never valid.
enum SecurityProfile {
    UNSET,
    PRODUCTION,
    DEMO
}

/// @notice Per-token snapshot status, written once inside `finalize()`. `NONE` (zero) means not snapshotted.
enum TokenStatus {
    NONE,
    SNAPSHOTTED,
    FAILED
}

/// @notice Why a balance probe failed. `NONE` means the probe succeeded.
enum ProbeFailure {
    NONE,
    NO_CODE,
    CALL_FAILED,
    BAD_SIZE
}

/// @notice Owner-configured durations in seconds.
struct Timings {
    uint64 checkInInterval;
    uint64 warningWindow;
    uint64 gracePeriod;
    uint64 challengePeriod;
}

/// @notice Profile-specific minimum durations in seconds (compile-time constants in each factory).
struct Bounds {
    uint64 minInterval;
    uint64 minWarning;
    uint64 minGrace;
    uint64 minChallenge;
}

/// @notice Per-token accounting held by a vault.
struct TokenInfo {
    bool allowlisted;
    TokenStatus status;
    uint256 snapshot;
    uint256 claimedTotal;
}

/// @notice Snapshot preview row returned by `InheritanceVault.previewSnapshot()`. Informational, not binding.
struct SnapshotPreview {
    address token;
    bool ok;
    uint256 balance;
    ProbeFailure reason;
}

/// @notice An action was attempted in a stage that does not allow it.
error WrongStage(Stage current);

/// @notice A zero address was supplied where a real address is required.
error ZeroAddress();
