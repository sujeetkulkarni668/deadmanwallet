import { expect } from "chai";
import { network } from "hardhat";

const DEMO_TIMINGS = {
  checkInInterval: 300n, // 5m
  warningWindow: 120n,   // 2m
  gracePeriod: 120n,     // 2m
  challengePeriod: 120n, // 2m
};

describe("DeadMan's Wallet E2E & Same-Block Ordering", function () {
  async function deployFixture() {
    const conn = await network.getOrCreate();
    const { ethers, networkHelpers } = conn;
    const [owner, ben1, ben2, g1, g2, g3, outsider] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const token = await MockERC20.deploy("Test USD", "TUSD");
    await token.waitForDeployment();
    const tokenAddr = await token.getAddress();

    const DemoVaultFactory = await ethers.getContractFactory("DemoVaultFactory");
    const factory = await DemoVaultFactory.deploy([tokenAddr]);
    await factory.waitForDeployment();

    const LegacyManager = await ethers.getContractFactory("LegacyManager");
    const legacy = await LegacyManager.deploy(await factory.getAddress());
    await legacy.waitForDeployment();

    const tx = await factory.connect(owner).createVault(DEMO_TIMINGS);
    const receipt = await tx.wait();
    const createdLog = receipt!.logs
      .map((l) => {
        try {
          return factory.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .find((p) => p?.name === "VaultCreated");

    const vaultAddr = createdLog!.args.vault as string;
    const vault = await ethers.getContractAt("InheritanceVault", vaultAddr);

    return { ethers, networkHelpers, owner, ben1, ben2, g1, g2, g3, outsider, token, tokenAddr, factory, legacy, vault };
  }

  it("executes the complete inheritance lifecycle end-to-end (deposit, recovery, guardian quorum, finalize, claim, legacy)", async function () {
    const { ethers, networkHelpers, owner, ben1, ben2, g1, g2, g3, token, tokenAddr, legacy, vault } =
      await deployFixture();

    // 1. Deposit ETH and ERC-20
    await owner.sendTransaction({ to: await vault.getAddress(), value: ethers.parseEther("2.0") });
    await token.mint(owner.address, ethers.parseEther("1000"));
    await token.connect(owner).approve(await vault.getAddress(), ethers.parseEther("1000"));
    await vault.connect(owner).addToken(tokenAddr);
    await vault.connect(owner).depositToken(tokenAddr, ethers.parseEther("1000"));

    // 2. Configure beneficiaries (70% / 30%) and guardians (2 of 3)
    await vault.connect(owner).setBeneficiaries([ben1.address, ben2.address], [7000, 3000]);
    await vault.connect(owner).setGuardians([g1.address, g2.address, g3.address], 2);

    // 3. Register Digital Legacy commitment
    const manifestHash = ethers.keccak256(ethers.toUtf8Bytes("encrypted-manifest-v1"));
    await expect(legacy.connect(owner).commit(await vault.getAddress(), manifestHash)).to.emit(
      legacy,
      "LegacyCommitted",
    );
    expect(await legacy.verify(await vault.getAddress(), 1, 1, manifestHash)).to.equal(true);

    // 4. Advance into WARNING -> GRACE_PERIOD -> GUARDIAN_REVIEW
    expect(await vault.stage()).to.equal(0n); // ACTIVE
    await networkHelpers.time.increase(190);
    expect(await vault.stage()).to.equal(1n); // WARNING
    await networkHelpers.time.increase(120);
    expect(await vault.stage()).to.equal(2n); // GRACE_PERIOD
    await networkHelpers.time.increase(120);
    expect(await vault.stage()).to.equal(3n); // GUARDIAN_REVIEW

    // 5. Guardians approve (quorum 2/3) -> FINAL_CHALLENGE
    const round1 = await vault.reviewRound();
    await vault.connect(g1).approve(round1);
    expect(await vault.stage()).to.equal(3n);
    await vault.connect(g2).approve(round1);
    expect(await vault.stage()).to.equal(4n); // FINAL_CHALLENGE

    // 6. Owner cancels during FINAL_CHALLENGE -> back to ACTIVE, round incremented
    await vault.connect(owner).cancelInheritance();
    expect(await vault.stage()).to.equal(0n);
    expect(await vault.reviewRound()).to.equal(round1 + 1n);

    // 7. Owner misses check-in again -> GUARDIAN_REVIEW -> quorum -> FINAL_CHALLENGE -> CLAIMABLE
    await networkHelpers.time.increase(430);
    expect(await vault.stage()).to.equal(3n);
    const round2 = await vault.reviewRound();
    await vault.connect(g1).approve(round2);
    await vault.connect(g3).approve(round2);
    expect(await vault.stage()).to.equal(4n); // FINAL_CHALLENGE
    await networkHelpers.time.increase(125);
    expect(await vault.stage()).to.equal(5n); // CLAIMABLE

    // 8. Finalize -> EXECUTED
    await vault.connect(ben1).finalize();
    expect(await vault.executed()).to.equal(true);
    expect(await vault.stage()).to.equal(6n); // EXECUTED

    // 9. Beneficiaries claim ETH & ERC-20; double-claim reverts
    const ben1EthBefore = await ethers.provider.getBalance(ben1.address);
    const claimTx = await vault.connect(ben1).claimETH();
    const claimRcpt = await claimTx.wait();
    const gasCost = claimRcpt!.gasUsed * claimRcpt!.gasPrice;
    const ben1EthAfter = await ethers.provider.getBalance(ben1.address);
    expect(ben1EthAfter + gasCost - ben1EthBefore).to.equal(ethers.parseEther("1.4"));

    await vault.connect(ben2).claimETH();
    await vault.connect(ben1).claimToken(tokenAddr);
    await vault.connect(ben2).claimToken(tokenAddr);

    expect(await token.balanceOf(ben1.address)).to.equal(ethers.parseEther("700"));
    expect(await token.balanceOf(ben2.address)).to.equal(ethers.parseEther("300"));

    await expect(vault.connect(ben1).claimETH()).to.be.revertedWithCustomError(vault, "AlreadyClaimed");
    await expect(vault.connect(owner).checkIn()).to.be.revertedWithCustomError(vault, "AlreadyExecuted");
  });

  it("A9/A18: handles same-block race between owner checkIn and finalize cleanly in both orders", async function () {
    const { ethers, networkHelpers, owner, ben1, g1, g2, g3, vault } = await deployFixture();

    await vault.connect(owner).setBeneficiaries([ben1.address], [10000]);
    await vault.connect(owner).setGuardians([g1.address, g2.address, g3.address], 2);

    // Move to CLAIMABLE
    await networkHelpers.time.increase(430);
    const round = await vault.reviewRound();
    await vault.connect(g1).approve(round);
    await vault.connect(g2).approve(round);
    await networkHelpers.time.increase(125);
    expect(await vault.stage()).to.equal(5n); // CLAIMABLE

    // Order 1: checkIn mined first in block -> finalize in same block reverts
    await ethers.provider.send("evm_setAutomine", [false]);
    try {
      const txCheckIn = await vault.connect(owner).checkIn();
      const txFinalize = await vault.connect(ben1).finalize({ gasLimit: 500_000 });
      await ethers.provider.send("evm_mine", []);

      const rcpt1 = await txCheckIn.wait();
      expect(rcpt1!.status).to.equal(1);
      await expect(txFinalize.wait()).to.be.rejected;
      expect(await vault.executed()).to.equal(false);
      expect(await vault.stage()).to.equal(0n); // ACTIVE
    } finally {
      await ethers.provider.send("evm_setAutomine", [true]);
    }

    // Move back to CLAIMABLE
    await networkHelpers.time.increase(430);
    const round2 = await vault.reviewRound();
    await vault.connect(g1).approve(round2);
    await vault.connect(g2).approve(round2);
    await networkHelpers.time.increase(125);

    // Order 2: finalize mined first in block -> checkIn in same block reverts
    await ethers.provider.send("evm_setAutomine", [false]);
    try {
      const txFinalize = await vault.connect(ben1).finalize();
      const txCheckIn = await vault.connect(owner).checkIn({ gasLimit: 500_000 });
      await ethers.provider.send("evm_mine", []);

      const rcpt1 = await txFinalize.wait();
      expect(rcpt1!.status).to.equal(1);
      await expect(txCheckIn.wait()).to.be.rejected;
      expect(await vault.executed()).to.equal(true);
    } finally {
      await ethers.provider.send("evm_setAutomine", [true]);
    }
  });
});
