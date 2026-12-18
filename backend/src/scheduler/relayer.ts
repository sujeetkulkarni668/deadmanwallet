import { Contract, Interface, Wallet, parseUnits, type Provider } from "ethers";
import type { Logger } from "pino";
import { VAULT_ABI } from "../chain/abi.generated.js";

const ADVANCE_IFACE = new Interface(["function advance() returns (uint8)"]);
export const ADVANCE_CALLDATA = ADVANCE_IFACE.encodeFunctionData("advance");

/**
 * The relayer may only ever submit `advance()`, a permissionless function that records and logs the stage. It has no
 * way to call `finalize()` or anything else: every transaction is checked against this allowlist before signing.
 */
export function assertAllowedCall(data: string): void {
  if (data.toLowerCase() !== ADVANCE_CALLDATA.toLowerCase()) {
    throw new Error("relayer may only call advance()");
  }
}

interface StageView {
  stage(): Promise<bigint>;
  recordedStage(): Promise<bigint>;
}

export class Relayer {
  private readonly wallet: Wallet;

  constructor(privateKey: string, provider: Provider, private readonly maxFeeGwei: number, private readonly log: Logger) {
    this.wallet = new Wallet(privateKey, provider);
  }

  get address(): string {
    return this.wallet.address;
  }

  /** Submits `advance()` if the recorded stage lags the derived stage. Returns the transaction hash or null. */
  async advanceIfNeeded(vaultAddress: string): Promise<string | null> {
    const view = new Contract(vaultAddress, VAULT_ABI, this.wallet.provider) as unknown as StageView;
    const [stage, recorded] = await Promise.all([view.stage(), view.recordedStage()]);
    if (stage === recorded) return null;

    const fee = await this.wallet.provider!.getFeeData();
    const cap = parseUnits(String(this.maxFeeGwei), "gwei");
    if (fee.maxFeePerGas && fee.maxFeePerGas > cap) {
      this.log.warn({ vault: vaultAddress }, "network fee above the configured relayer cap; not advancing now");
      return null;
    }

    const tx = { to: vaultAddress, data: ADVANCE_CALLDATA, value: 0n };
    assertAllowedCall(tx.data);
    const sent = await this.wallet.sendTransaction(tx);
    this.log.info({ vault: vaultAddress, hash: sent.hash }, "relayer submitted advance()");
    return sent.hash;
  }
}
