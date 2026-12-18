// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {
    Stage,
    SecurityProfile,
    TokenStatus,
    ProbeFailure,
    Timings,
    Bounds,
    TokenInfo,
    SnapshotPreview,
    WrongStage,
    ZeroAddress
} from "./VaultTypes.sol";
import {TimingLib} from "./TimingLib.sol";
import {TokenProbeLib} from "./TokenProbeLib.sol";
import {GuardianModule} from "./GuardianModule.sol";
import {IInheritanceVault} from "./interfaces/IInheritanceVault.sol";
import {IVaultFactory} from "./interfaces/IVaultFactory.sol";

/// @title InheritanceVault
/// @notice One owner's inheritance vault, deployed as an EIP-1167 clone by a factory.
/// @dev SECURITY MODEL (see docs/SECURITY.md):
///      - No proxy admin, no upgrade path, no owner transfer, no pause, no emergency administrator.
///      - Guardians can only call `approve(expectedRound)`.
///      - The lifecycle stage is DERIVED from stored timestamps and flags in `stage()`. No keeper is needed;
///        `advance()` only records and logs.
///      - Recovery (`checkIn`, `cancelInheritance`) is impossible once `executed`. Claims require `executed`. So no
///        claim can follow a successful recovery, in any transaction ordering.
///      - `finalize()` snapshots ETH and every allowlisted token atomically. Claims read only those snapshots.
///      - Per-vault values are never `immutable`: this contract's code is shared by every clone.
///      - `ReentrancyGuard` starts at storage value 0 in a clone. OpenZeppelin's guard only rejects the ENTERED
///        value, so 0 behaves as "not entered". Tests A11 and A13 and `test_cloneReentrancyGuardWorks` verify this
///        on a real clone instead of assuming it.
contract InheritanceVault is IInheritanceVault, Initializable, ReentrancyGuard, GuardianModule {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------ constants

    uint256 public constant MAX_BENEFICIARIES = 10;
    uint256 public constant MAX_TOKENS = 8;
    uint256 public constant TOTAL_BPS = 10_000;

    // ------------------------------------------------------------------ state

    address public override owner;
    SecurityProfile public securityProfile;
    bool public override executed;
    Stage public recordedStage;
    address public factory;
    uint64 public lastCheckIn;

    Timings internal _timings;
    Bounds internal _bounds;

    address[] internal _beneficiaries;
    mapping(address => uint16) public bpsOf;

    address[] internal _tokenList;
    mapping(address => TokenInfo) internal _tokenInfo;

    uint256 public ethSnapshot;
    uint256 public ethClaimedTotal;
    mapping(address => bool) public ethClaimed;
    mapping(address => mapping(address => bool)) public tokenClaimed;

    // ------------------------------------------------------------------ events

    event VaultInitialized(address indexed vaultOwner, address indexed creator, SecurityProfile profile, Timings initialTimings);
    event CheckedIn(address indexed by, uint64 at, uint64 round);
    event InheritanceCancelled(address indexed by, Stage fromStage, uint64 round);
    event TimingsSet(Timings newTimings, uint64 at);
    event BeneficiariesSet(address[] accounts, uint16[] shares);
    event TokenAdded(address indexed token);
    event TokenRemoved(address indexed token);
    event Deposited(address indexed from, address indexed asset, uint256 amount);
    event Withdrawn(address indexed to, address indexed asset, uint256 amount);
    event StageAdvanced(Stage from, Stage to, uint64 at);
    event Finalized(address indexed caller, uint256 ethAmount, uint64 at);
    event TokenSnapshot(address indexed token, TokenStatus status, uint256 amount, ProbeFailure reason);
    event Claimed(address indexed beneficiary, address indexed recipient, address indexed asset, uint256 amount);

    // ------------------------------------------------------------------ errors

    error NotOwner();
    error NotBeneficiary();
    error AlreadyExecuted();
    error NotExecuted();
    error InvalidProfile();
    error LengthMismatch();
    error TooManyBeneficiaries(uint256 count);
    error BeneficiaryIsOwner(address account);
    error BeneficiaryIsGuardian(address account);
    error DuplicateBeneficiary(address account);
    error ZeroAllocation(address account);
    error AllocationNotComplete(uint256 totalBps);
    error NoBeneficiaries();
    error TooManyTokens();
    error TokenAlreadyAllowlisted(address token);
    error TokenNotAllowlisted(address token);
    error TokenNotSupported(address token);
    error TokenProbeFailed(address token, ProbeFailure reason);
    error ZeroAmount();
    error InsufficientBalance();
    error TransferFailed();
    error TransferAmountMismatch(uint256 expected, uint256 received);
    error AlreadyClaimed();
    error NothingToClaim();
    error TokenNotSnapshotted(address token);
    error TokenFailed(address token);
    error InvalidRecipient(address recipient);

    // ------------------------------------------------------------------ modifiers

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier notExecuted() {
        if (executed) revert AlreadyExecuted();
        _;
    }

    /// @dev Configuration is changeable only while the vault is ACTIVE or WARNING (and therefore never after
    ///      `executed`). Within those stages no guardian vote or quorum can exist.
    modifier whenConfigurable() {
        Stage current = stage();
        if (current != Stage.ACTIVE && current != Stage.WARNING) revert WrongStage(current);
        _;
    }

    // ------------------------------------------------------------------ construction

    /// @dev Locks the implementation contract against direct initialization. Clones are unaffected because
    ///      constructor effects live in the implementation's own storage.
    constructor() {
        _disableInitializers();
    }

    /// @notice Initializes a freshly created clone. Called by the factory in the same transaction as creation.
    /// @dev `msg.sender` is recorded as the factory. Nobody else can initialize a factory-created clone because
    ///      creation and initialization happen atomically and `initializer` is one-shot.
    function initialize(address owner_, SecurityProfile profile_, Bounds memory bounds_, Timings memory timings_)
        external
        override
        initializer
    {
        if (owner_ == address(0)) revert ZeroAddress();
        if (profile_ == SecurityProfile.UNSET) revert InvalidProfile();
        TimingLib.validate(timings_, bounds_);

        owner = owner_;
        securityProfile = profile_;
        factory = msg.sender;
        _bounds = bounds_;
        _timings = timings_;
        lastCheckIn = uint64(block.timestamp);
        recordedStage = Stage.ACTIVE;

        emit VaultInitialized(owner_, msg.sender, profile_, timings_);
    }

    // ------------------------------------------------------------------ lifecycle

    /// @notice Current lifecycle stage, derived from stored state and `block.timestamp`.
    function stage() public view override returns (Stage) {
        return TimingLib.stageAt(_timings, lastCheckIn, quorumReachedAt, executed, block.timestamp);
    }

    /// @notice Check-in deadline: `lastCheckIn + checkInInterval`.
    function deadline() external view returns (uint256) {
        return TimingLib.deadlineOf(_timings, lastCheckIn);
    }

    function timings() external view returns (Timings memory) {
        return _timings;
    }

    function bounds() external view returns (Bounds memory) {
        return _bounds;
    }

    /// @notice Records the current derived stage and emits `StageAdvanced` if it changed. Permissionless; never
    ///         required for correctness.
    function advance() external returns (Stage) {
        _syncStage();
        return recordedStage;
    }

    /// @notice Owner proves liveness. Allowed in every stage except EXECUTED.
    /// @dev Resets the deadline, clears quorum and increments the review round (invalidating old guardian votes).
    function checkIn() external onlyOwner notExecuted {
        _recover();
        emit CheckedIn(msg.sender, uint64(block.timestamp), reviewRound);
    }

    /// @notice Owner cancels a pending inheritance process. Allowed from GUARDIAN_REVIEW through CLAIMABLE.
    function cancelInheritance() external onlyOwner notExecuted {
        Stage current = stage();
        if (
            current != Stage.GUARDIAN_REVIEW && current != Stage.FINAL_CHALLENGE && current != Stage.CLAIMABLE
        ) revert WrongStage(current);
        _recover();
        emit InheritanceCancelled(msg.sender, current, reviewRound);
    }

    /// @notice Replaces the timing set. Validated as a whole; resets the check-in timer.
    /// @dev Only in ACTIVE or WARNING, where no quorum or votes can exist, so there is no stale quorum to clear.
    ///      Resetting `lastCheckIn` guarantees a timing change can never push the vault into a later stage.
    function setTimings(Timings calldata newTimings) external onlyOwner whenConfigurable {
        Timings memory t = newTimings;
        TimingLib.validate(t, _bounds);
        _timings = t;
        lastCheckIn = uint64(block.timestamp);
        emit TimingsSet(t, lastCheckIn);
        _syncStage();
    }

    function _recover() internal {
        lastCheckIn = uint64(block.timestamp);
        _resetReview();
        _syncStage();
    }

    function _syncStage() internal override {
        Stage current = stage();
        Stage previous = recordedStage;
        if (current != previous) {
            recordedStage = current;
            emit StageAdvanced(previous, current, uint64(block.timestamp));
        }
    }

    function _currentStage() internal view override returns (Stage) {
        return stage();
    }

    // ------------------------------------------------------------------ beneficiaries

    /// @notice Replaces the whole beneficiary list atomically. Empty clears; otherwise basis points sum to 10,000.
    function setBeneficiaries(address[] calldata addrs, uint16[] calldata bps) external onlyOwner whenConfigurable {
        uint256 n = addrs.length;
        if (n != bps.length) revert LengthMismatch();
        if (n > MAX_BENEFICIARIES) revert TooManyBeneficiaries(n);

        uint256 old = _beneficiaries.length;
        for (uint256 i = 0; i < old; ++i) {
            delete bpsOf[_beneficiaries[i]];
        }
        delete _beneficiaries;

        uint256 total;
        for (uint256 i = 0; i < n; ++i) {
            address account = addrs[i];
            uint16 share = bps[i];
            if (account == address(0)) revert ZeroAddress();
            if (account == owner) revert BeneficiaryIsOwner(account);
            if (isGuardian[account]) revert BeneficiaryIsGuardian(account);
            if (bpsOf[account] != 0) revert DuplicateBeneficiary(account);
            if (share == 0) revert ZeroAllocation(account);
            bpsOf[account] = share;
            _beneficiaries.push(account);
            total += share;
        }
        if (n != 0 && total != TOTAL_BPS) revert AllocationNotComplete(total);

        emit BeneficiariesSet(addrs, bps);
    }

    function beneficiaries() external view returns (address[] memory accounts, uint16[] memory shares) {
        uint256 n = _beneficiaries.length;
        accounts = new address[](n);
        shares = new uint16[](n);
        for (uint256 i = 0; i < n; ++i) {
            accounts[i] = _beneficiaries[i];
            shares[i] = bpsOf[accounts[i]];
        }
    }

    function beneficiaryCount() external view returns (uint256) {
        return _beneficiaries.length;
    }

    function _isBeneficiary(address account) internal view override returns (bool) {
        return bpsOf[account] != 0;
    }

    // ------------------------------------------------------------------ guardians

    /// @notice Replaces the whole guardian set atomically: empty (threshold 0) or a valid set (see GuardianModule).
    function setGuardians(address[] calldata newGuardians, uint8 newThreshold) external onlyOwner whenConfigurable {
        _setGuardians(newGuardians, newThreshold, owner);
    }

    // ------------------------------------------------------------------ token allowlist

    /// @notice Allowlists a token from the factory's immutable curated list. The token must pass the balance probe.
    function addToken(address token) external onlyOwner whenConfigurable {
        if (token == address(0)) revert ZeroAddress();
        if (_tokenInfo[token].allowlisted) revert TokenAlreadyAllowlisted(token);
        if (_tokenList.length >= MAX_TOKENS) revert TooManyTokens();
        if (!IVaultFactory(factory).isSupportedToken(token)) revert TokenNotSupported(token);

        (bool ok,, ProbeFailure reason) = TokenProbeLib.probe(token, address(this));
        if (!ok) revert TokenProbeFailed(token, reason);

        _tokenInfo[token].allowlisted = true;
        _tokenList.push(token);
        emit TokenAdded(token);
    }

    function removeToken(address token) external onlyOwner whenConfigurable {
        if (!_tokenInfo[token].allowlisted) revert TokenNotAllowlisted(token);
        delete _tokenInfo[token];

        uint256 n = _tokenList.length;
        for (uint256 i = 0; i < n; ++i) {
            if (_tokenList[i] == token) {
                _tokenList[i] = _tokenList[n - 1];
                _tokenList.pop();
                break;
            }
        }
        emit TokenRemoved(token);
    }

    function tokenList() external view returns (address[] memory) {
        return _tokenList;
    }

    function tokenInfo(address token) external view returns (TokenInfo memory) {
        return _tokenInfo[token];
    }

    // ------------------------------------------------------------------ deposits and withdrawals

    /// @notice ETH deposits. Direct sends from anyone are accepted until the vault is executed.
    receive() external payable {
        if (executed) revert AlreadyExecuted();
        if (msg.value == 0) revert ZeroAmount();
        emit Deposited(msg.sender, address(0), msg.value);
    }

    /// @notice Deposits an allowlisted token. The received balance delta must equal `amount` exactly, which rejects
    ///         tokens that take a fee on this transfer. It cannot detect rebasing (see SECURITY section 5.1).
    function depositToken(address token, uint256 amount) external nonReentrant notExecuted {
        if (!_tokenInfo[token].allowlisted) revert TokenNotAllowlisted(token);
        if (amount == 0) revert ZeroAmount();

        IERC20 erc20 = IERC20(token);
        uint256 balanceBefore = erc20.balanceOf(address(this));
        erc20.safeTransferFrom(msg.sender, address(this), amount);
        uint256 balanceAfter = erc20.balanceOf(address(this));

        if (balanceAfter < balanceBefore || balanceAfter - balanceBefore != amount) {
            revert TransferAmountMismatch(amount, balanceAfter >= balanceBefore ? balanceAfter - balanceBefore : 0);
        }
        emit Deposited(msg.sender, token, amount);
    }

    /// @notice Owner withdraws ETH to themselves. Available until EXECUTED. Does not count as a check-in.
    function withdrawETH(uint256 amount) external onlyOwner notExecuted nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (amount > address(this).balance) revert InsufficientBalance();
        emit Withdrawn(msg.sender, address(0), amount);
        (bool ok,) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    /// @notice Owner withdraws any ERC-20 held by the vault to themselves. Available until EXECUTED.
    function withdrawToken(address token, uint256 amount) external onlyOwner notExecuted nonReentrant {
        if (token == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        emit Withdrawn(msg.sender, token, amount);
        IERC20(token).safeTransfer(msg.sender, amount);
    }

    // ------------------------------------------------------------------ finalization

    /// @notice Executes the inheritance. Permissionless, CLAIMABLE only.
    /// @dev Effects first: `executed` is set before any external interaction. ETH and every allowlisted token are
    ///      snapshotted in this one transaction. A token that fails its probe is marked FAILED and cannot affect
    ///      ETH or other tokens. If the caller supplied too little gas the probe reverts and this whole call
    ///      reverts; no valid token is ever marked FAILED because of the caller's gas limit.
    ///      Statuses and snapshots are written here and nowhere else (invariant I8).
    function finalize() external nonReentrant {
        Stage current = stage();
        if (current != Stage.CLAIMABLE) revert WrongStage(current);
        if (_beneficiaries.length == 0) revert NoBeneficiaries();
        if (!_guardianConfigValid()) revert GuardianConfigInvalid();

        executed = true;

        uint256 ethAmount = address(this).balance;
        ethSnapshot = ethAmount;

        uint256 n = _tokenList.length;
        for (uint256 i = 0; i < n; ++i) {
            address token = _tokenList[i];
            (bool ok, uint256 balance, ProbeFailure reason) = TokenProbeLib.probe(token, address(this));
            TokenInfo storage info = _tokenInfo[token];
            if (ok) {
                info.status = TokenStatus.SNAPSHOTTED;
                info.snapshot = balance;
                emit TokenSnapshot(token, TokenStatus.SNAPSHOTTED, balance, ProbeFailure.NONE);
            } else {
                info.status = TokenStatus.FAILED;
                emit TokenSnapshot(token, TokenStatus.FAILED, 0, reason);
            }
        }

        emit Finalized(msg.sender, ethAmount, uint64(block.timestamp));
        _syncStage();
    }

    /// @notice What a snapshot would record if taken now. Informational and not binding.
    function previewSnapshot() external view returns (uint256 ethBalance, SnapshotPreview[] memory items) {
        ethBalance = address(this).balance;
        uint256 n = _tokenList.length;
        items = new SnapshotPreview[](n);
        for (uint256 i = 0; i < n; ++i) {
            address token = _tokenList[i];
            (bool ok, uint256 balance, ProbeFailure reason) = TokenProbeLib.probe(token, address(this));
            items[i] = SnapshotPreview({token: token, ok: ok, balance: balance, reason: reason});
        }
    }

    // ------------------------------------------------------------------ claims

    function claimETH() external {
        _claimETH(msg.sender);
    }

    function claimETHTo(address recipient) external {
        _claimETH(recipient);
    }

    function claimToken(address token) external {
        _claimToken(token, msg.sender);
    }

    function claimTokenTo(address token, address recipient) external {
        _claimToken(token, recipient);
    }

    /// @dev The caller is always the beneficiary (`msg.sender`); `recipient` only chooses the destination.
    ///      Checks, then effects (flag and totals), then the transfer. Reverts roll back the flag.
    function _claimETH(address recipient) private nonReentrant {
        _requireClaimant(recipient);
        if (ethClaimed[msg.sender]) revert AlreadyClaimed();

        uint256 amount = Math.mulDiv(ethSnapshot, bpsOf[msg.sender], TOTAL_BPS);
        if (amount == 0) revert NothingToClaim();

        ethClaimed[msg.sender] = true;
        ethClaimedTotal += amount;
        emit Claimed(msg.sender, recipient, address(0), amount);

        (bool ok,) = payable(recipient).call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function _claimToken(address token, address recipient) private nonReentrant {
        _requireClaimant(recipient);

        TokenInfo storage info = _tokenInfo[token];
        if (info.status == TokenStatus.NONE) revert TokenNotSnapshotted(token);
        if (info.status == TokenStatus.FAILED) revert TokenFailed(token);
        if (tokenClaimed[token][msg.sender]) revert AlreadyClaimed();

        uint256 amount = Math.mulDiv(info.snapshot, bpsOf[msg.sender], TOTAL_BPS);
        if (amount == 0) revert NothingToClaim();

        tokenClaimed[token][msg.sender] = true;
        info.claimedTotal += amount;
        emit Claimed(msg.sender, recipient, token, amount);

        IERC20(token).safeTransfer(recipient, amount);
    }

    function _requireClaimant(address recipient) private view {
        if (!executed) revert NotExecuted();
        if (bpsOf[msg.sender] == 0) revert NotBeneficiary();
        if (recipient == address(0)) revert ZeroAddress();
        if (recipient == address(this)) revert InvalidRecipient(recipient);
    }

    // ------------------------------------------------------------------ claim views

    /// @notice A beneficiary's entitlement from the stored snapshot. `asset == address(0)` means ETH. Zero before
    ///         execution, and zero for tokens that are not SNAPSHOTTED.
    function entitlement(address asset, address beneficiary) external view returns (uint256) {
        if (!executed) return 0;
        uint256 share = bpsOf[beneficiary];
        if (asset == address(0)) return Math.mulDiv(ethSnapshot, share, TOTAL_BPS);
        TokenInfo storage info = _tokenInfo[asset];
        if (info.status != TokenStatus.SNAPSHOTTED) return 0;
        return Math.mulDiv(info.snapshot, share, TOTAL_BPS);
    }

    function hasClaimed(address asset, address beneficiary) external view returns (bool) {
        return asset == address(0) ? ethClaimed[beneficiary] : tokenClaimed[asset][beneficiary];
    }
}
