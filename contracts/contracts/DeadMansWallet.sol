// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title DeadMansWallet
/// @notice Simple, single-contract digital inheritance wallet for ETH.
/// @dev Keeps all logic in one readable file:
///      1. Owner creates a vault with check-in, warning, grace, and challenge timings.
///      2. Owner deposits/withdraws ETH, sets beneficiaries (total = 10,000 bps = 100%), and sets guardians (M-of-N).
///      3. If the owner stops checking in, guardians vote during GUARDIAN_REVIEW.
///      4. After quorum + FINAL_CHALLENGE, anyone can finalize(), and beneficiaries claim their ETH share.
contract DeadMansWallet {
    enum Stage {
        ACTIVE,
        WARNING,
        GRACE_PERIOD,
        GUARDIAN_REVIEW,
        FINAL_CHALLENGE,
        CLAIMABLE,
        EXECUTED
    }

    struct Vault {
        address owner;
        uint64 checkInInterval;
        uint64 warningWindow;
        uint64 gracePeriod;
        uint64 challengePeriod;
        uint64 lastCheckIn;
        uint64 quorumReachedAt;
        uint64 reviewRound;
        uint8 threshold;
        bool executed;
        uint256 ethBalance;
        uint256 ethSnapshot;
        address[] beneficiaries;
        address[] guardians;
    }

    uint16 public constant TOTAL_BPS = 10_000;
    uint256 public nextVaultId = 1;

    mapping(uint256 => Vault) private _vaults;
    mapping(address => uint256[]) private _vaultsOf;

    // vaultId => beneficiary => allocation in basis points (100% = 10_000)
    mapping(uint256 => mapping(address => uint16)) public bpsOf;
    // vaultId => beneficiary => already claimed
    mapping(uint256 => mapping(address => bool)) public hasClaimed;

    // vaultId => account => is guardian
    mapping(uint256 => mapping(address => bool)) public isGuardian;
    // vaultId => round => guardian => voted
    mapping(uint256 => mapping(uint64 => mapping(address => bool))) public hasApproved;
    // vaultId => round => approval count
    mapping(uint256 => mapping(uint64 => uint8)) public approvalCount;

    bool private _locked;

    event VaultCreated(uint256 indexed vaultId, address indexed owner);
    event Deposited(uint256 indexed vaultId, address indexed from, uint256 amount);
    event Withdrawn(uint256 indexed vaultId, address indexed to, uint256 amount);
    event CheckedIn(uint256 indexed vaultId, address indexed owner, uint64 at);
    event InheritanceCancelled(uint256 indexed vaultId, address indexed owner);
    event BeneficiariesUpdated(uint256 indexed vaultId, address[] accounts, uint16[] shares);
    event GuardiansUpdated(uint256 indexed vaultId, address[] members, uint8 threshold);
    event GuardianApproved(uint256 indexed vaultId, address indexed guardian, uint64 round, uint8 count);
    event Finalized(uint256 indexed vaultId, uint256 ethSnapshot);
    event Claimed(uint256 indexed vaultId, address indexed beneficiary, uint256 amount);

    modifier onlyOwner(uint256 vaultId) {
        require(_vaults[vaultId].owner == msg.sender, "Not vault owner");
        _;
    }

    modifier notExecuted(uint256 vaultId) {
        require(!_vaults[vaultId].executed, "Already executed");
        _;
    }

    modifier nonReentrant() {
        require(!_locked, "Reentrancy");
        _locked = true;
        _;
        _locked = false;
    }

    // ------------------------------------------------------------------ Vault Creation & Funding

    function createVault(
        uint64 checkInInterval,
        uint64 warningWindow,
        uint64 gracePeriod,
        uint64 challengePeriod
    ) external returns (uint256 vaultId) {
        require(checkInInterval > 0 && warningWindow > 0 && gracePeriod > 0 && challengePeriod > 0, "Zero timing");
        require(warningWindow < checkInInterval, "Warning >= interval");

        vaultId = nextVaultId++;
        Vault storage v = _vaults[vaultId];
        v.owner = msg.sender;
        v.checkInInterval = checkInInterval;
        v.warningWindow = warningWindow;
        v.gracePeriod = gracePeriod;
        v.challengePeriod = challengePeriod;
        v.lastCheckIn = uint64(block.timestamp);
        v.reviewRound = 1;

        _vaultsOf[msg.sender].push(vaultId);
        emit VaultCreated(vaultId, msg.sender);
    }

    function deposit(uint256 vaultId) external payable notExecuted(vaultId) {
        require(_vaults[vaultId].owner != address(0), "Unknown vault");
        require(msg.value > 0, "Zero ETH");
        _vaults[vaultId].ethBalance += msg.value;
        emit Deposited(vaultId, msg.sender, msg.value);
    }

    function withdraw(uint256 vaultId, uint256 amount) external onlyOwner(vaultId) notExecuted(vaultId) nonReentrant {
        Vault storage v = _vaults[vaultId];
        require(amount > 0 && amount <= v.ethBalance, "Invalid amount");
        v.ethBalance -= amount;
        emit Withdrawn(vaultId, msg.sender, amount);
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "ETH transfer failed");
    }

    // ------------------------------------------------------------------ Configuration (ACTIVE / WARNING only)

    function setBeneficiaries(uint256 vaultId, address[] calldata addrs, uint16[] calldata bps)
        external
        onlyOwner(vaultId)
        notExecuted(vaultId)
    {
        Stage st = stageOf(vaultId);
        require(st == Stage.ACTIVE || st == Stage.WARNING, "Locked in current stage");
        require(addrs.length == bps.length && addrs.length <= 10, "Invalid list");

        Vault storage v = _vaults[vaultId];
        for (uint256 i = 0; i < v.beneficiaries.length; i++) {
            delete bpsOf[vaultId][v.beneficiaries[i]];
        }
        delete v.beneficiaries;

        uint256 total = 0;
        for (uint256 i = 0; i < addrs.length; i++) {
            address b = addrs[i];
            require(b != address(0) && b != v.owner && !isGuardian[vaultId][b], "Invalid beneficiary");
            require(bpsOf[vaultId][b] == 0 && bps[i] > 0, "Duplicate or zero share");
            bpsOf[vaultId][b] = bps[i];
            v.beneficiaries.push(b);
            total += bps[i];
        }
        require(addrs.length == 0 || total == TOTAL_BPS, "Total must be 100%");
        emit BeneficiariesUpdated(vaultId, addrs, bps);
    }

    function setGuardians(uint256 vaultId, address[] calldata members, uint8 threshold)
        external
        onlyOwner(vaultId)
        notExecuted(vaultId)
    {
        Stage st = stageOf(vaultId);
        require(st == Stage.ACTIVE || st == Stage.WARNING, "Locked in current stage");

        Vault storage v = _vaults[vaultId];
        if (members.length == 0) {
            require(threshold == 0, "Threshold must be 0");
        } else {
            require(members.length >= 2 && members.length <= 7, "Need 2-7 guardians");
            require(threshold >= 2 && threshold <= members.length, "Invalid threshold");
        }

        for (uint256 i = 0; i < v.guardians.length; i++) {
            isGuardian[vaultId][v.guardians[i]] = false;
        }
        delete v.guardians;

        for (uint256 i = 0; i < members.length; i++) {
            address g = members[i];
            require(g != address(0) && g != v.owner && bpsOf[vaultId][g] == 0, "Invalid guardian");
            require(!isGuardian[vaultId][g], "Duplicate guardian");
            isGuardian[vaultId][g] = true;
            v.guardians.push(g);
        }

        v.threshold = threshold;
        v.quorumReachedAt = 0;
        v.reviewRound += 1;
        emit GuardiansUpdated(vaultId, members, threshold);
    }

    // ------------------------------------------------------------------ Lifecycle: Check-in, Guardian Vote, Finalize, Claim

    function checkIn(uint256 vaultId) external onlyOwner(vaultId) notExecuted(vaultId) {
        Vault storage v = _vaults[vaultId];
        v.lastCheckIn = uint64(block.timestamp);
        v.quorumReachedAt = 0;
        v.reviewRound += 1;
        emit CheckedIn(vaultId, msg.sender, v.lastCheckIn);
    }

    function cancelInheritance(uint256 vaultId) external onlyOwner(vaultId) notExecuted(vaultId) {
        Stage st = stageOf(vaultId);
        require(st >= Stage.GUARDIAN_REVIEW && st <= Stage.CLAIMABLE, "Nothing to cancel");
        Vault storage v = _vaults[vaultId];
        v.lastCheckIn = uint64(block.timestamp);
        v.quorumReachedAt = 0;
        v.reviewRound += 1;
        emit InheritanceCancelled(vaultId, msg.sender);
    }

    function approve(uint256 vaultId) external notExecuted(vaultId) {
        require(isGuardian[vaultId][msg.sender], "Not a guardian");
        require(stageOf(vaultId) == Stage.GUARDIAN_REVIEW, "Not in guardian review");

        Vault storage v = _vaults[vaultId];
        uint64 round = v.reviewRound;
        require(!hasApproved[vaultId][round][msg.sender], "Already approved");

        hasApproved[vaultId][round][msg.sender] = true;
        uint8 count = approvalCount[vaultId][round] + 1;
        approvalCount[vaultId][round] = count;
        emit GuardianApproved(vaultId, msg.sender, round, count);

        if (count >= v.threshold) {
            v.quorumReachedAt = uint64(block.timestamp);
        }
    }

    function finalize(uint256 vaultId) external notExecuted(vaultId) {
        require(stageOf(vaultId) == Stage.CLAIMABLE, "Not claimable");
        Vault storage v = _vaults[vaultId];
        require(v.beneficiaries.length > 0, "No beneficiaries");
        v.executed = true;
        v.ethSnapshot = v.ethBalance;
        emit Finalized(vaultId, v.ethSnapshot);
    }

    function claim(uint256 vaultId) external nonReentrant {
        Vault storage v = _vaults[vaultId];
        require(v.executed, "Not finalized");
        uint16 share = bpsOf[vaultId][msg.sender];
        require(share > 0, "Not a beneficiary");
        require(!hasClaimed[vaultId][msg.sender], "Already claimed");

        uint256 payout = (v.ethSnapshot * share) / TOTAL_BPS;
        require(payout > 0, "Nothing to claim");

        hasClaimed[vaultId][msg.sender] = true;
        v.ethBalance -= payout;
        emit Claimed(vaultId, msg.sender, payout);

        (bool ok, ) = payable(msg.sender).call{value: payout}("");
        require(ok, "ETH transfer failed");
    }

    // ------------------------------------------------------------------ Views

    function stageOf(uint256 vaultId) public view returns (Stage) {
        Vault storage v = _vaults[vaultId];
        require(v.owner != address(0), "Unknown vault");
        if (v.executed) return Stage.EXECUTED;
        if (v.quorumReachedAt != 0) {
            return block.timestamp >= uint256(v.quorumReachedAt) + v.challengePeriod
                ? Stage.CLAIMABLE
                : Stage.FINAL_CHALLENGE;
        }
        uint256 deadline = uint256(v.lastCheckIn) + v.checkInInterval;
        if (block.timestamp + v.warningWindow < deadline) return Stage.ACTIVE;
        if (block.timestamp < deadline) return Stage.WARNING;
        if (block.timestamp < deadline + v.gracePeriod) return Stage.GRACE_PERIOD;
        return Stage.GUARDIAN_REVIEW;
    }

    struct VaultView {
        address owner;
        uint64 checkInInterval;
        uint64 warningWindow;
        uint64 gracePeriod;
        uint64 challengePeriod;
        uint64 lastCheckIn;
        uint64 quorumReachedAt;
        uint64 reviewRound;
        uint8 threshold;
        uint8 approvals;
        bool executed;
        uint256 ethBalance;
        uint256 ethSnapshot;
        Stage stage;
    }

    function getVault(uint256 vaultId) external view returns (VaultView memory) {
        Vault storage v = _vaults[vaultId];
        require(v.owner != address(0), "Unknown vault");
        return VaultView({
            owner: v.owner,
            checkInInterval: v.checkInInterval,
            warningWindow: v.warningWindow,
            gracePeriod: v.gracePeriod,
            challengePeriod: v.challengePeriod,
            lastCheckIn: v.lastCheckIn,
            quorumReachedAt: v.quorumReachedAt,
            reviewRound: v.reviewRound,
            threshold: v.threshold,
            approvals: approvalCount[vaultId][v.reviewRound],
            executed: v.executed,
            ethBalance: v.ethBalance,
            ethSnapshot: v.ethSnapshot,
            stage: stageOf(vaultId)
        });
    }

    function getBeneficiaries(uint256 vaultId) external view returns (address[] memory addrs, uint16[] memory shares) {
        Vault storage v = _vaults[vaultId];
        addrs = v.beneficiaries;
        shares = new uint16[](addrs.length);
        for (uint256 i = 0; i < addrs.length; i++) {
            shares[i] = bpsOf[vaultId][addrs[i]];
        }
    }

    function getGuardians(uint256 vaultId) external view returns (address[] memory members, bool[] memory approved) {
        Vault storage v = _vaults[vaultId];
        members = v.guardians;
        approved = new bool[](members.length);
        for (uint256 i = 0; i < members.length; i++) {
            approved[i] = hasApproved[vaultId][v.reviewRound][members[i]];
        }
    }

    function getVaultsOf(address owner) external view returns (uint256[] memory) {
        return _vaultsOf[owner];
    }

    function claimableAmount(uint256 vaultId, address beneficiary) external view returns (uint256) {
        Vault storage v = _vaults[vaultId];
        if (!v.executed || hasClaimed[vaultId][beneficiary]) return 0;
        return (v.ethSnapshot * bpsOf[vaultId][beneficiary]) / TOTAL_BPS;
    }
}
