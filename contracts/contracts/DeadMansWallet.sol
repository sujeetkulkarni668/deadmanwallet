// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title DeadMansWallet
/// @notice Simple, single-contract digital inheritance wallet for ETH.
/// @dev Flow:
///      1. Owner creates a vault with check-in, warning, and grace timings + beneficiaries (total = 10,000 bps = 100%).
///      2. Owner deposits/withdraws ETH and checks in periodically to stay in ACTIVE/WARNING.
///      3. If the owner misses check-in + grace period, stage becomes CLAIMABLE.
///      4. Any listed beneficiary connects their wallet and calls claim(vaultId) to receive their ETH share.
contract DeadMansWallet {
    enum Stage {
        ACTIVE,
        WARNING,
        GRACE_PERIOD,
        CLAIMABLE,
        EXECUTED
    }

    struct Vault {
        address owner;
        uint64 checkInInterval;
        uint64 warningWindow;
        uint64 gracePeriod;
        uint64 lastCheckIn;
        bool executed;
        uint256 ethBalance;
        uint256 ethSnapshot;
        address[] beneficiaries;
    }

    uint16 public constant TOTAL_BPS = 10_000;
    uint256 public nextVaultId = 1;

    mapping(uint256 => Vault) private _vaults;
    mapping(address => uint256[]) private _vaultsOf;
    mapping(address => uint256[]) private _beneficiaryVaults;
    mapping(address => mapping(uint256 => bool)) private _listedForBeneficiary;

    // vaultId => beneficiary => allocation in basis points (100% = 10_000)
    mapping(uint256 => mapping(address => uint16)) public bpsOf;
    // vaultId => beneficiary => display name
    mapping(uint256 => mapping(address => string)) public nameOf;
    // vaultId => beneficiary => already claimed
    mapping(uint256 => mapping(address => bool)) public hasClaimed;

    bool private _locked;

    event VaultCreated(uint256 indexed vaultId, address indexed owner);
    event Deposited(uint256 indexed vaultId, address indexed from, uint256 amount);
    event Withdrawn(uint256 indexed vaultId, address indexed to, uint256 amount);
    event CheckedIn(uint256 indexed vaultId, address indexed owner, uint64 at);
    event BeneficiariesUpdated(uint256 indexed vaultId, address[] accounts, uint16[] shares);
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
        address[] calldata beneficiaries,
        string[] calldata names,
        uint16[] calldata bps
    ) external payable returns (uint256 vaultId) {
        require(checkInInterval > 0 && warningWindow > 0 && gracePeriod > 0, "Zero timing");
        require(warningWindow < checkInInterval, "Warning >= interval");

        vaultId = nextVaultId++;
        Vault storage v = _vaults[vaultId];
        v.owner = msg.sender;
        v.checkInInterval = checkInInterval;
        v.warningWindow = warningWindow;
        v.gracePeriod = gracePeriod;
        v.lastCheckIn = uint64(block.timestamp);

        _vaultsOf[msg.sender].push(vaultId);
        emit VaultCreated(vaultId, msg.sender);

        _applyBeneficiaries(vaultId, beneficiaries, names, bps);

        if (msg.value > 0) {
            v.ethBalance = msg.value;
            emit Deposited(vaultId, msg.sender, msg.value);
        }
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

    // ------------------------------------------------------------------ Beneficiaries & Check-In

    function setBeneficiaries(uint256 vaultId, address[] calldata addrs, string[] calldata names, uint16[] calldata bps)
        external
        onlyOwner(vaultId)
        notExecuted(vaultId)
    {
        Stage st = stageOf(vaultId);
        require(st == Stage.ACTIVE || st == Stage.WARNING, "Locked in current stage");
        _applyBeneficiaries(vaultId, addrs, names, bps);
    }

    function _applyBeneficiaries(uint256 vaultId, address[] calldata addrs, string[] calldata names, uint16[] calldata bps) private {
        require(addrs.length > 0 && addrs.length == bps.length && addrs.length == names.length && addrs.length <= 10, "Need 1-10 beneficiaries");

        Vault storage v = _vaults[vaultId];
        for (uint256 i = 0; i < v.beneficiaries.length; i++) {
            delete bpsOf[vaultId][v.beneficiaries[i]];
            delete nameOf[vaultId][v.beneficiaries[i]];
        }
        delete v.beneficiaries;

        uint256 total = 0;
        for (uint256 i = 0; i < addrs.length; i++) {
            address b = addrs[i];
            require(b != address(0) && b != v.owner, "Invalid beneficiary");
            require(bpsOf[vaultId][b] == 0 && bps[i] > 0, "Duplicate or zero share");
            bpsOf[vaultId][b] = bps[i];
            nameOf[vaultId][b] = names[i];
            v.beneficiaries.push(b);
            if (!_listedForBeneficiary[b][vaultId]) {
                _listedForBeneficiary[b][vaultId] = true;
                _beneficiaryVaults[b].push(vaultId);
            }
            total += bps[i];
        }
        require(total == TOTAL_BPS, "Total must be 100%");
        emit BeneficiariesUpdated(vaultId, addrs, bps);
    }

    function checkIn(uint256 vaultId) external onlyOwner(vaultId) notExecuted(vaultId) {
        Vault storage v = _vaults[vaultId];
        v.lastCheckIn = uint64(block.timestamp);
        emit CheckedIn(vaultId, msg.sender, v.lastCheckIn);
    }

    // ------------------------------------------------------------------ Beneficiary Claim

    function claim(uint256 vaultId) external nonReentrant {
        Vault storage v = _vaults[vaultId];
        require(v.owner != address(0), "Unknown vault");

        if (!v.executed) {
            require(stageOf(vaultId) == Stage.CLAIMABLE, "Not claimable yet");
            v.executed = true;
            v.ethSnapshot = v.ethBalance;
            emit Finalized(vaultId, v.ethSnapshot);
        }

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

        uint256 deadline = uint256(v.lastCheckIn) + v.checkInInterval;
        if (block.timestamp + v.warningWindow < deadline) return Stage.ACTIVE;
        if (block.timestamp < deadline) return Stage.WARNING;
        if (block.timestamp < deadline + v.gracePeriod) return Stage.GRACE_PERIOD;
        return Stage.CLAIMABLE;
    }

    struct VaultView {
        address owner;
        uint64 checkInInterval;
        uint64 warningWindow;
        uint64 gracePeriod;
        uint64 lastCheckIn;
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
            lastCheckIn: v.lastCheckIn,
            executed: v.executed,
            ethBalance: v.ethBalance,
            ethSnapshot: v.ethSnapshot,
            stage: stageOf(vaultId)
        });
    }

    function getBeneficiaries(uint256 vaultId) external view returns (address[] memory addrs, string[] memory names, uint16[] memory shares) {
        Vault storage v = _vaults[vaultId];
        addrs = v.beneficiaries;
        names = new string[](addrs.length);
        shares = new uint16[](addrs.length);
        for (uint256 i = 0; i < addrs.length; i++) {
            names[i] = nameOf[vaultId][addrs[i]];
            shares[i] = bpsOf[vaultId][addrs[i]];
        }
    }

    function getVaultsOf(address owner) external view returns (uint256[] memory) {
        return _vaultsOf[owner];
    }

    function getVaultsForBeneficiary(address beneficiary) external view returns (uint256[] memory) {
        uint256[] storage all = _beneficiaryVaults[beneficiary];
        uint256 count = 0;
        for (uint256 i = 0; i < all.length; i++) {
            if (bpsOf[all[i]][beneficiary] > 0) count++;
        }
        uint256[] memory result = new uint256[](count);
        uint256 idx = 0;
        for (uint256 i = 0; i < all.length; i++) {
            if (bpsOf[all[i]][beneficiary] > 0) {
                result[idx++] = all[i];
            }
        }
        return result;
    }

    function claimableAmount(uint256 vaultId, address beneficiary) external view returns (uint256) {
        Vault storage v = _vaults[vaultId];
        if (v.owner == address(0) || hasClaimed[vaultId][beneficiary]) return 0;
        uint16 share = bpsOf[vaultId][beneficiary];
        if (share == 0) return 0;
        if (v.executed) return (v.ethSnapshot * share) / TOTAL_BPS;
        if (stageOf(vaultId) == Stage.CLAIMABLE) return (v.ethBalance * share) / TOTAL_BPS;
        return 0;
    }
}
