# Known limitations

## Project state

- The repository is **incomplete**. The contract layer and most of its tests are written; the backend, frontend, Digital Legacy client crypto, deployment scripts, Docker Compose, CI and several documents are not started. See `FILE_MANIFEST.md`.
- **Nothing has been compiled, executed or audited.** Treat every behaviour described in the documents as intended, not verified.
- Dependency versions are not pinned yet: they are pinned by `npm install --save-exact` and the lockfile on the developer's machine.
- The Hardhat 3 configuration, the forge-std tag and several cheatcodes (`vm.chainId`, `vm.recordLogs`, `vm.expectEmit`) are unverified against a real install.

## Protocol limitations (by design, see SECURITY.md section 12)

- Inactivity is not proof of death or incapacity. This is not a legal will.
- If the owner is alive but loses their wallet key, the protocol cannot recover it and the assets may pass to the beneficiaries.
- Guardians who collude and a silent owner can complete the process. Funds still go only to configured beneficiaries.
- A guardian quorum that becomes impossible (lost guardian keys) locks the vault permanently.
- A beneficiary who loses their key before claiming loses that share.
- A token whose balance probe fails at finalization is marked FAILED and its balance is stranded permanently. Tokens not allowlisted at finalization, direct transfers after finalization, forced ETH and rounding dust are also unclaimable.
- A balance-delta check at deposit cannot detect rebasing tokens. They are excluded only by curating each factory's immutable token list, which is a human process.
- Adding a token to the curated list requires deploying a new factory.
- The gas constants in `TokenProbeLib` are provisional until measured.
- The owner can lose the race against a permissionless `finalize()` if their recovery transaction is delayed past the end of the challenge period.
- Digital Legacy is experimental and has no key release. There is no code for it yet beyond the commitment registry.
