export interface StoredBlock {
  number: number;
  hash: string;
}

export interface ForkResult {
  /** True if the highest stored block no longer matches the chain. */
  reorged: boolean;
  /** Highest stored block that still matches the chain, or null if none of the retained blocks match. */
  forkPoint: number | null;
}

/**
 * Finds the common ancestor between what was indexed and what the chain says now.
 * `stored` must be sorted from the highest block number to the lowest.
 */
export async function findForkPoint(
  stored: readonly StoredBlock[],
  currentHash: (blockNumber: number) => Promise<string | null>,
): Promise<ForkResult> {
  if (stored.length === 0) return { reorged: false, forkPoint: null };

  for (let i = 0; i < stored.length; i++) {
    const block = stored[i]!;
    const hash = await currentHash(block.number);
    if (hash !== null && hash.toLowerCase() === block.hash.toLowerCase()) {
      return { reorged: i > 0, forkPoint: block.number };
    }
  }
  return { reorged: true, forkPoint: null };
}
