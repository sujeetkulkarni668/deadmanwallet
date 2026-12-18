import { Interface, type Log } from "ethers";
import type { Prisma } from "@prisma/client";
import type { Logger } from "pino";
import type { Db } from "../database/prisma.js";
import { FACTORY_ABI, LEGACY_ABI, VAULT_ABI } from "../chain/abi.generated.js";
import { findForkPoint } from "./forkPoint.js";
import { argsToJson } from "./serialize.js";

export interface ChainSource {
  getBlockNumber(): Promise<number>;
  getBlock(n: number): Promise<{ number: number; hash: string | null; parentHash: string; timestamp: number } | null>;
  getLogs(filter: { address: string | string[]; fromBlock: number; toBlock: number }): Promise<ReadonlyArray<Log>>;
}

export interface IndexerConfig {
  chainId: number;
  factories: string[];
  registries: string[];
  startBlock: number;
  confirmations: number;
  batchSize: number;
  maxReorgDepth: number;
  maxBatches?: number;
}

const CHECKPOINT = "main";
const ADDRESS_CHUNK = 50;

/**
 * Event indexer. The blockchain stays the source of truth; this only records what happened so the UI can show
 * history and the notifier knows which vaults exist.
 *
 * Properties: events are only read up to (head - confirmations); every batch is written in one database transaction
 * together with its checkpoint, so a crash never leaves a checkpoint ahead of its events; event rows are unique on
 * (chainId, txHash, logIndex), so replaying a range is harmless; block hashes are retained so a reorg deeper than
 * the confirmation depth is detected and rolled back.
 */
export class Indexer {
  private readonly factoryIface = new Interface(FACTORY_ABI);
  private readonly vaultIface = new Interface(VAULT_ABI);
  private readonly legacyIface = new Interface(LEGACY_ABI);

  constructor(
    private readonly db: Db,
    private readonly chain: ChainSource,
    private readonly cfg: IndexerConfig,
    private readonly log: Logger,
  ) {}

  /** Runs until `signal` aborts. RPC and database failures back off and retry; the checkpoint never skips ahead. */
  async run(signal: AbortSignal, pollMs: number): Promise<void> {
    let delay = pollMs;
    while (!signal.aborted) {
      try {
        await this.tick();
        delay = pollMs;
      } catch (err) {
        this.log.error({ err }, "indexer tick failed; will retry");
        delay = Math.min(delay * 2, 120_000);
      }
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, delay);
        signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
      });
    }
  }

  /** One pass: reconcile any reorg, then index every confirmed block that has not been processed. */
  async tick(): Promise<void> {
    await this.handleReorg();

    const head = await this.chain.getBlockNumber();
    const safeHead = head - this.cfg.confirmations;
    let from = (await this.checkpoint()) + 1;

    let batches = 0;
    const limit = this.cfg.maxBatches ?? Infinity;
    while (from <= safeHead && batches < limit) {
      const to = Math.min(from + this.cfg.batchSize - 1, safeHead);
      await this.processRange(from, to);
      from = to + 1;
      batches++;
    }
  }

  private async checkpoint(): Promise<number> {
    const row = await this.db.indexerCheckpoint.findUnique({ where: { name: CHECKPOINT } });
    return row ? Number(row.lastProcessedBlock) : this.cfg.startBlock - 1;
  }

  // ------------------------------------------------------------------ reorg handling

  private async handleReorg(): Promise<void> {
    const stored = await this.db.indexedBlock.findMany({
      where: { chainId: this.cfg.chainId },
      orderBy: { number: "desc" },
      take: this.cfg.maxReorgDepth + 1,
    });
    if (stored.length === 0) return;

    const result = await findForkPoint(
      stored.map((b) => ({ number: Number(b.number), hash: b.hash })),
      async (n) => (await this.chain.getBlock(n))?.hash ?? null,
    );
    if (!result.reorged) return;

    const previous = await this.checkpoint();
    const oldest = Number(stored[stored.length - 1]!.number);
    const forkPoint = result.forkPoint ?? oldest - 1;
    this.log.warn({ forkPoint, previous, matched: result.forkPoint !== null }, "chain reorganisation detected; rolling back");
    await this.rollback(forkPoint, previous);
  }

  private async rollback(forkPoint: number, previous: number): Promise<void> {
    const chainId = this.cfg.chainId;
    const fork = BigInt(forkPoint);
    await this.db.$transaction([
      this.db.indexedEvent.deleteMany({ where: { chainId, blockNumber: { gt: fork } } }),
      this.db.legacyMetadata.deleteMany({ where: { createdBlock: { gt: fork }, vault: { chainId } } }),
      this.db.vault.deleteMany({ where: { chainId, createdBlock: { gt: fork } } }),
      this.db.indexedBlock.deleteMany({ where: { chainId, number: { gt: fork } } }),
      this.db.indexerCheckpoint.upsert({
        where: { name: CHECKPOINT },
        create: { name: CHECKPOINT, chainId, lastProcessedBlock: fork },
        update: { lastProcessedBlock: fork },
      }),
      this.db.reorgLog.create({ data: { chainId, forkPoint: fork, previousCheckpoint: BigInt(previous), depth: Math.max(0, previous - forkPoint) } }),
    ]);
  }

  // ------------------------------------------------------------------ batch processing

  private async processRange(from: number, to: number): Promise<void> {
    const { chainId, factories, registries } = this.cfg;

    // Pass 1: factory logs, which reveal new vaults.
    const factoryLogs = factories.length ? await this.chain.getLogs({ address: factories, fromBlock: from, toBlock: to }) : [];
    const created = new Map<string, { factory: string; owner: string; profile: string; block: number; txHash: string }>();
    for (const log of factoryLogs) {
      const parsed = this.safeParse(this.factoryIface, log);
      if (parsed?.name === "VaultCreated") {
        created.set(String(parsed.args.vault).toLowerCase(), {
          factory: log.address.toLowerCase(),
          owner: String(parsed.args.owner).toLowerCase(),
          profile: Number(parsed.args.profile) === 2 ? "DEMO" : "PRODUCTION",
          block: log.blockNumber,
          txHash: log.transactionHash,
        });
      }
    }

    // Pass 2: logs of every known vault (including the ones just discovered) and of the legacy registries.
    const known = (await this.db.vault.findMany({ where: { chainId }, select: { address: true } })).map((v) => v.address);
    const vaultAddresses = [...new Set([...known, ...created.keys()])];
    const vaultLogs: Log[] = [];
    for (let i = 0; i < vaultAddresses.length; i += ADDRESS_CHUNK) {
      vaultLogs.push(...(await this.chain.getLogs({ address: vaultAddresses.slice(i, i + ADDRESS_CHUNK), fromBlock: from, toBlock: to })));
    }
    const registryLogs = registries.length ? await this.chain.getLogs({ address: registries, fromBlock: from, toBlock: to }) : [];

    const all = [...factoryLogs, ...vaultLogs, ...registryLogs].sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index);

    // Block data for every block with an event, plus the last block of the batch (for reorg detection).
    const blockNumbers = new Set<number>([to, ...all.map((l) => l.blockNumber)]);
    const blocks = new Map<number, { hash: string; parentHash: string; timestamp: number }>();
    for (const n of blockNumbers) {
      const b = await this.chain.getBlock(n);
      if (!b || !b.hash) throw new Error(`block ${n} not available`);
      blocks.set(n, { hash: b.hash, parentHash: b.parentHash, timestamp: b.timestamp });
    }
    for (const log of all) {
      if (blocks.get(log.blockNumber)!.hash.toLowerCase() !== log.blockHash.toLowerCase()) {
        throw new Error(`block ${log.blockNumber} changed while indexing; will retry`); // reorg mid-batch: nothing written
      }
    }

    const factorySet = new Set(factories);
    const registrySet = new Set(registries);
    const eventRows: Prisma.IndexedEventCreateManyInput[] = [];
    const legacyCommits: { vault: string; sequence: number; commitment: string; block: number }[] = [];

    for (const log of all) {
      const emitter = log.address.toLowerCase();
      const iface = factorySet.has(emitter) ? this.factoryIface : registrySet.has(emitter) ? this.legacyIface : this.vaultIface;
      const parsed = this.safeParse(iface, log);
      if (!parsed) continue;

      const args = argsToJson(parsed);
      const vaultAddress = iface === this.vaultIface ? emitter : typeof args.vault === "string" ? args.vault.toLowerCase() : null;
      if (parsed.name === "LegacyCommitted" && vaultAddress) {
        legacyCommits.push({ vault: vaultAddress, sequence: Number(args.sequence), commitment: String(args.commitment), block: log.blockNumber });
      }
      eventRows.push({
        chainId,
        blockNumber: BigInt(log.blockNumber),
        blockHash: log.blockHash.toLowerCase(),
        txHash: log.transactionHash.toLowerCase(),
        logIndex: log.index,
        emitter,
        vaultAddress,
        name: parsed.name,
        args: args as Prisma.InputJsonValue,
        blockTimestamp: new Date(blocks.get(log.blockNumber)!.timestamp * 1000),
      });
    }

    await this.db.$transaction(async (tx) => {
      if (eventRows.length) await tx.indexedEvent.createMany({ data: eventRows, skipDuplicates: true });

      for (const [address, v] of created) {
        await tx.vault.upsert({
          where: { chainId_address: { chainId, address } },
          create: {
            chainId, address, factoryAddress: v.factory, ownerAddress: v.owner, profile: v.profile,
            createdBlock: BigInt(v.block), createdTxHash: v.txHash.toLowerCase(),
          },
          update: {},
        });
      }

      for (const c of legacyCommits) {
        const vault = await tx.vault.findUnique({ where: { chainId_address: { chainId, address: c.vault } } });
        if (!vault) continue;
        await tx.legacyMetadata.upsert({
          where: { vaultId_sequence: { vaultId: vault.id, sequence: c.sequence } },
          create: { vaultId: vault.id, sequence: c.sequence, commitment: c.commitment, createdBlock: BigInt(c.block) },
          update: { commitment: c.commitment },
        });
      }

      for (const [number, b] of blocks) {
        await tx.indexedBlock.upsert({
          where: { chainId_number: { chainId, number: BigInt(number) } },
          create: { chainId, number: BigInt(number), hash: b.hash.toLowerCase(), parentHash: b.parentHash.toLowerCase() },
          update: { hash: b.hash.toLowerCase(), parentHash: b.parentHash.toLowerCase() },
        });
      }
      await tx.indexedBlock.deleteMany({ where: { chainId, number: { lt: BigInt(Math.max(0, to - this.cfg.maxReorgDepth * 2)) } } });

      await tx.indexerCheckpoint.upsert({
        where: { name: CHECKPOINT },
        create: { name: CHECKPOINT, chainId, lastProcessedBlock: BigInt(to) },
        update: { lastProcessedBlock: BigInt(to) },
      });
    });

    this.log.info({ from, to, events: eventRows.length, newVaults: created.size }, "indexed range");
  }

  private safeParse(iface: Interface, log: Log) {
    try {
      return iface.parseLog({ topics: [...log.topics], data: log.data });
    } catch {
      return null;
    }
  }
}
