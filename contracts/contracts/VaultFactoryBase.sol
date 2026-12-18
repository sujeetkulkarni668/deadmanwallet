// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";

import {SecurityProfile, Bounds, Timings, ZeroAddress} from "./VaultTypes.sol";
import {TimingLib} from "./TimingLib.sol";
import {InheritanceVault} from "./InheritanceVault.sol";
import {IInheritanceVault} from "./interfaces/IInheritanceVault.sol";
import {IVaultFactory} from "./interfaces/IVaultFactory.sol";

/// @title VaultFactoryBase
/// @notice Creates, initializes and registers EIP-1167 vault clones. Subclasses fix the security profile and the
///         timing floors as compile-time constants.
/// @dev SECURITY PROPERTIES
///      - The constructor deploys the one InheritanceVault implementation itself, so the implementation is exactly
///        this repository's audited code and is locked by its own constructor (`_disableInitializers`).
///      - `createVault` clones and initializes in ONE call frame of ONE transaction. There is no function that
///        creates a clone without initializing it, and no function that creates a vault for another owner. No other
///        transaction can be ordered between creation and initialization, and if initialization reverts the clone
///        creation reverts with it. This removes the uninitialized-clone takeover window.
///      - The curated token list is written in the constructor and never changes (no mutator exists).
///      - There is no administrator, no pause, and no upgrade path.
///      - `isVault` is true only for clones this factory initialized. A third party can still clone the public
///        implementation and initialize it themselves; such a vault is NOT registered here, and the legacy registry
///        and the UI both refuse unregistered vaults.
abstract contract VaultFactoryBase is IVaultFactory {
    uint256 public constant MAX_SUPPORTED_TOKENS = 32;

    /// @inheritdoc IVaultFactory
    address public immutable override implementation;

    /// @inheritdoc IVaultFactory
    mapping(address => bool) public override isVault;

    mapping(address => address[]) private _vaultsOf;
    address[] private _allVaults;

    mapping(address => bool) private _supported;
    address[] private _supportedList;

    event VaultCreated(address indexed owner, address indexed vault, SecurityProfile profile, Timings timings);

    error TooManySupportedTokens(uint256 count);
    error TokenHasNoCode(address token);
    error DuplicateSupportedToken(address token);

    /// @param supportedTokens_ Curated ERC-20 list: no zero or duplicate entries, every entry has code, at most 32,
    ///        may be empty. Rebasing tokens must not be placed in a production list (curation is a human process).
    constructor(address[] memory supportedTokens_) {
        uint256 n = supportedTokens_.length;
        if (n > MAX_SUPPORTED_TOKENS) revert TooManySupportedTokens(n);
        for (uint256 i = 0; i < n; ++i) {
            address token = supportedTokens_[i];
            if (token == address(0)) revert ZeroAddress();
            if (token.code.length == 0) revert TokenHasNoCode(token);
            if (_supported[token]) revert DuplicateSupportedToken(token);
            _supported[token] = true;
            _supportedList.push(token);
        }
        implementation = address(new InheritanceVault());
    }

    // ------------------------------------------------------------------ profile (compile-time constants in subclasses)

    function securityProfile() public pure virtual override returns (SecurityProfile);

    function bounds() public pure virtual override returns (Bounds memory);

    // ------------------------------------------------------------------ creation

    /// @notice Creates a vault owned by `msg.sender`. Clone, initialize, register and emit, atomically.
    function createVault(Timings calldata timings) external override returns (address vault) {
        Timings memory t = timings;
        Bounds memory b = bounds();
        SecurityProfile profile = securityProfile();

        // Fail early with the precise error. The vault validates again inside `initialize`.
        TimingLib.validate(t, b);

        vault = Clones.clone(implementation);
        IInheritanceVault(vault).initialize(msg.sender, profile, b, t);

        isVault[vault] = true;
        _vaultsOf[msg.sender].push(vault);
        _allVaults.push(vault);

        emit VaultCreated(msg.sender, vault, profile, t);
    }

    // ------------------------------------------------------------------ registry views

    function vaultsOf(address vaultOwner) external view returns (address[] memory) {
        return _vaultsOf[vaultOwner];
    }

    function vaultCount() external view returns (uint256) {
        return _allVaults.length;
    }

    function vaultAt(uint256 index) external view returns (address) {
        return _allVaults[index];
    }

    function isSupportedToken(address token) external view override returns (bool) {
        return _supported[token];
    }

    function supportedTokens() external view returns (address[] memory) {
        return _supportedList;
    }
}
