// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Stage, WrongStage, ZeroAddress} from "./VaultTypes.sol";

/// @title GuardianModule
/// @notice Guardian set, quorum and review-round bookkeeping, inherited by InheritanceVault.
/// @dev Guardians have exactly one write permission: `approve(expectedRound)`. They cannot move assets, change
///      ownership, change beneficiaries or timings, or force execution. The vault supplies stage information and
///      beneficiary lookups through the abstract hooks, so this module never touches vault funds.
///
///      Invariant I9: the guardian set is either empty or satisfies D14 (3 to 7 members, 2 <= threshold <= count - 1).
///      It holds in every reachable state because the set can only be replaced atomically by `_setGuardians`.
///
///      Votes live in a per-round namespace (`reviewRound`). Recovery and any guardian-set change increment the
///      round, so an approval from an earlier round can never count toward a later one.
abstract contract GuardianModule {
    uint8 public constant MAX_GUARDIANS = 7;
    uint8 public constant MIN_GUARDIANS = 3;
    uint8 public constant MIN_THRESHOLD = 2;

    address[] internal _guardians;
    mapping(address => bool) public isGuardian;
    uint8 public threshold;

    /// @notice Namespace for guardian votes. Increments on recovery and on every guardian-set change.
    uint64 public reviewRound;

    /// @notice 0 until quorum is reached in the current round, then the timestamp of the quorum-completing vote.
    uint64 public quorumReachedAt;

    mapping(uint64 => uint8) public approvalCount;
    mapping(uint64 => mapping(address => bool)) public hasApproved;

    event GuardiansSet(address[] members, uint8 newThreshold, uint64 round);
    event GuardianApproved(address indexed guardian, uint64 indexed round, uint8 approvals);
    event QuorumReached(uint64 indexed round, uint64 reachedAt);

    error NotGuardian();
    error StaleRound(uint64 current, uint256 provided);
    error AlreadyApproved();
    error GuardianConfigInvalid();
    error InvalidGuardianCount(uint256 count);
    error InvalidThreshold(uint8 provided);
    error GuardianIsOwner(address guardian);
    error GuardianIsBeneficiary(address guardian);
    error DuplicateGuardian(address guardian);

    // ------------------------------------------------------------------ hooks supplied by the vault

    function _currentStage() internal view virtual returns (Stage);

    function _syncStage() internal virtual;

    function _isBeneficiary(address account) internal view virtual returns (bool);

    // ------------------------------------------------------------------ guardian approval

    /// @notice A guardian approves the inheritance review for `expectedRound`.
    /// @dev Requires stage GUARDIAN_REVIEW, a matching round, a valid guardian configuration and no earlier vote
    ///      by this guardian in this round. The vote that reaches the threshold records `quorumReachedAt`.
    function approve(uint256 expectedRound) external {
        if (!isGuardian[msg.sender]) revert NotGuardian();

        Stage current = _currentStage();
        if (current != Stage.GUARDIAN_REVIEW) revert WrongStage(current);

        uint64 round = reviewRound;
        if (expectedRound != round) revert StaleRound(round, expectedRound);
        if (!_guardianConfigValid()) revert GuardianConfigInvalid();
        if (hasApproved[round][msg.sender]) revert AlreadyApproved();

        hasApproved[round][msg.sender] = true;
        uint8 count = approvalCount[round] + 1;
        approvalCount[round] = count;
        emit GuardianApproved(msg.sender, round, count);

        if (count >= threshold) {
            uint64 reachedAt = uint64(block.timestamp);
            quorumReachedAt = reachedAt;
            emit QuorumReached(round, reachedAt);
        }

        _syncStage();
    }

    // ------------------------------------------------------------------ views

    function guardians() external view returns (address[] memory) {
        return _guardians;
    }

    function guardianCount() external view returns (uint256) {
        return _guardians.length;
    }

    /// @notice True when the current set is non-empty and satisfies D14.
    function guardianConfigValid() external view returns (bool) {
        return _guardianConfigValid();
    }

    // ------------------------------------------------------------------ internal

    function _guardianConfigValid() internal view returns (bool) {
        uint256 n = _guardians.length;
        if (n < MIN_GUARDIANS || n > MAX_GUARDIANS) return false;
        return threshold >= MIN_THRESHOLD && uint256(threshold) + 1 <= n;
    }

    /// @dev Replaces the whole guardian set atomically. Any revert rolls back the clearing of the old set.
    ///      An empty set requires `newThreshold == 0`.
    function _setGuardians(address[] calldata newGuardians, uint8 newThreshold, address vaultOwner) internal {
        uint256 n = newGuardians.length;
        if (n == 0) {
            if (newThreshold != 0) revert InvalidThreshold(newThreshold);
        } else {
            if (n < MIN_GUARDIANS || n > MAX_GUARDIANS) revert InvalidGuardianCount(n);
            if (newThreshold < MIN_THRESHOLD || uint256(newThreshold) + 1 > n) revert InvalidThreshold(newThreshold);
        }

        uint256 old = _guardians.length;
        for (uint256 i = 0; i < old; ++i) {
            isGuardian[_guardians[i]] = false;
        }
        delete _guardians;

        for (uint256 i = 0; i < n; ++i) {
            address g = newGuardians[i];
            if (g == address(0)) revert ZeroAddress();
            if (g == vaultOwner) revert GuardianIsOwner(g);
            if (_isBeneficiary(g)) revert GuardianIsBeneficiary(g);
            if (isGuardian[g]) revert DuplicateGuardian(g);
            isGuardian[g] = true;
            _guardians.push(g);
        }

        threshold = newThreshold;
        reviewRound += 1; // votes cast under the previous set can never count again
        emit GuardiansSet(newGuardians, newThreshold, reviewRound);
    }

    /// @dev Used by recovery: clears quorum and starts a fresh vote namespace.
    function _resetReview() internal {
        quorumReachedAt = 0;
        reviewRound += 1;
    }
}
