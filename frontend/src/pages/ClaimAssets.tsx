import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { AddressLink, EmptyState, ErrorBlock, LoadingBlock, Notice, PageHeader, Section, StageBadge, Stat, TxLink, useNow } from "@/components/common/parts";
import { CONTRACT_ADDRESS } from "@/contracts/config";
import { fetchVault, fetchVaultEvents, getReadProvider, walletContract } from "@/contracts/simpleClient";
import { describeError } from "@/utils/errors";
import { bpsToPercent, formatDuration, formatUnitsStr, sameAddress } from "@/utils/format";
import { STAGE, describeStage, timelineOf } from "@/utils/stage";
import { useWallet } from "@/wallet/WalletContext";

function ClaimCard({
  vaultId,
  beneficiary,
  onTx,
  activeTx,
}: {
  vaultId: bigint;
  beneficiary: string;
  onTx: (label: string, vaultId: bigint) => Promise<void>;
  activeTx?: { vaultId: bigint; kind: "info" | "destructive"; text: string; hash?: string } | null;
}) {
  const { browserProvider, wrongNetwork } = useWallet();
  const provider = getReadProvider(browserProvider);

  const q = useQuery({
    queryKey: ["claim-vault", vaultId.toString(), beneficiary],
    enabled: Boolean(provider && CONTRACT_ADDRESS),
    queryFn: async () => {
      const c = walletContract(provider!);
      const [vault, claimed, claimable, events] = await Promise.all([
        fetchVault(provider!, vaultId),
        c.hasClaimed(vaultId, beneficiary),
        c.claimableAmount(vaultId, beneficiary),
        fetchVaultEvents(provider!, vaultId),
      ]);
      const claimedEvent = events.find((e) => e.name === "Claimed");
      return { vault, claimed, claimable, claimedTxHash: claimedEvent?.txHash };
    },
    refetchInterval: 5_000,
  });

  if (q.isPending) return <LoadingBlock label={`Checking Vault #${vaultId.toString()}…`} />;
  if (q.isError || !q.data) return <ErrorBlock message={describeError(q.error)} onRetry={() => void q.refetch()} />;

  const { vault: v, claimed, claimable, claimedTxHash } = q.data;
  const entry = v.beneficiaries.find((b) => sameAddress(b.address, beneficiary));
  const now = useNow();
  const t = timelineOf(v);
  const untilClaimable = t.graceEnd - now;

  const stageInfo = describeStage({
    stage: v.stage,
    now,
    lastCheckIn: v.lastCheckIn,
    checkInInterval: v.checkInInterval,
    warningWindow: v.warningWindow,
    gracePeriod: v.gracePeriod,
    beneficiaryCount: v.beneficiaries.length,
  });

  const canClaim = Boolean(entry) && !claimed && claimable > 0n && (v.stage === STAGE.CLAIMABLE || v.executed) && !wrongNetwork;
  const cardTx = activeTx && activeTx.vaultId === vaultId ? activeTx : null;
  const displayHash = cardTx?.hash ?? (claimed ? claimedTxHash : undefined);

  return (
    <Card>
      <CardContent className="space-y-4 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Link to={`/vault/${v.vaultId.toString()}`} className="font-mono text-lg font-semibold text-primary hover:underline">
              Vault #{v.vaultId.toString()}
            </Link>
            <div className="text-xs text-muted-foreground">Owner: <AddressLink address={v.owner} /></div>
          </div>
          <StageBadge stage={v.stage} severity={stageInfo.severity} />
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Your share" value={entry ? bpsToPercent(entry.bps) : "Not listed"} hint={entry?.name ? `Beneficiary: ${entry.name}` : undefined} />
          <Stat
            label="Claimable ETH"
            value={claimed ? "Claimed" : `${formatUnitsStr(claimable, 18)} ETH`}
            hint={!v.executed && v.stage < STAGE.CLAIMABLE && entry ? `Est. ${formatUnitsStr((v.ethBalance * BigInt(entry.bps)) / 10_000n, 18)} ETH` : undefined}
          />
          <Stat label="Vault balance" value={`${formatUnitsStr(v.ethBalance, 18)} ETH`} />
          <Stat
            label="Unlock timer"
            value={v.executed || v.stage >= STAGE.CLAIMABLE ? "Unlocked" : untilClaimable > 0 ? formatDuration(untilClaimable) : "Ready"}
          />
        </div>

        {!entry && (
          <Notice variant="warning">Your connected wallet is not listed as a beneficiary on this vault.</Notice>
        )}
        {entry && claimed && (
          <Notice variant="info">You have already claimed your share from this vault.</Notice>
        )}
        {entry && !claimed && v.stage < STAGE.CLAIMABLE && !v.executed && (
          <p className="text-sm text-muted-foreground">{stageInfo.next}</p>
        )}

        <div className="flex flex-wrap gap-2">
          {canClaim && (
            <Button onClick={() => void onTx("Claimed ETH", v.vaultId)}>
              Claim {formatUnitsStr(claimable, 18)} ETH
            </Button>
          )}
          <Button variant="outline" asChild>
            <Link to={`/vault/${v.vaultId.toString()}`}>Inspect vault</Link>
          </Button>
        </div>

        {(cardTx || displayHash) && (
          <div className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-sm">
            {cardTx && (
              <div className={cardTx.kind === "destructive" ? "text-destructive" : "text-muted-foreground"}>
                {cardTx.text}
              </div>
            )}
            {displayHash && (
              <div className={cardTx ? "mt-1" : ""}>
                <TxLink hash={displayHash} label="View claim transaction on Sepolia Etherscan" />
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function ClaimAssets() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const wallet = useWallet();
  const qc = useQueryClient();
  const provider = getReadProvider(wallet.browserProvider);
  const [lookupId, setLookupId] = useState(id ?? "");
  const [txMsg, setTxMsg] = useState<{ vaultId: bigint; kind: "info" | "destructive"; text: string; hash?: string } | null>(null);

  const benVaults = useQuery({
    queryKey: ["beneficiary-vaults", wallet.address, CONTRACT_ADDRESS],
    enabled: Boolean(provider && wallet.address && CONTRACT_ADDRESS),
    queryFn: async () => (await walletContract(provider!).getVaultsForBeneficiary(wallet.address!)) as bigint[],
    refetchInterval: 10_000,
  });

  const handleClaim = async (label: string, vaultId: bigint) => {
    setTxMsg(null);
    try {
      const signer = await wallet.getSigner();
      const tx = await walletContract(signer).claim(vaultId);
      setTxMsg({ vaultId, kind: "info", text: `${label} submitted to MetaMask. Waiting for Sepolia confirmation…`, hash: tx.hash });
      await tx.wait(1);
      await qc.invalidateQueries({ queryKey: ["claim-vault"] });
      await qc.invalidateQueries({ queryKey: ["simple-vault", vaultId.toString()] });
      setTxMsg({ vaultId, kind: "info", text: `${label} confirmed on Sepolia.`, hash: tx.hash });
    } catch (err) {
      setTxMsg({ vaultId, kind: "destructive", text: describeError(err) });
    }
  };

  const directId = id && /^\d+$/.test(id) ? BigInt(id) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Claim Assets"
        description="Connect your beneficiary MetaMask wallet to view vaults assigned to you and claim ETH when unlocked."
      />

      {wallet.status !== "connected" && (
        <Notice variant="info" title="Connect MetaMask">
          Connect the beneficiary wallet address to verify eligibility and claim assets.
        </Notice>
      )}

      {wallet.status === "connected" && wallet.address && directId && (
        <Section title={`Shared Vault #${directId.toString()}`}>
          <ClaimCard vaultId={directId} beneficiary={wallet.address} onTx={handleClaim} activeTx={txMsg} />
        </Section>
      )}

      {wallet.status === "connected" && wallet.address && (
        <Section title="Vaults naming you as beneficiary">
          {benVaults.isPending && <LoadingBlock label="Checking your beneficiary vaults…" />}
          {benVaults.isError && <ErrorBlock message={describeError(benVaults.error)} onRetry={() => void benVaults.refetch()} />}
          {benVaults.data && benVaults.data.length === 0 && (
            <EmptyState title="No inherited vaults found">
              When a vault owner adds your wallet address ({wallet.address}) as a beneficiary, it will appear here automatically.
            </EmptyState>
          )}
          <div className="space-y-4">
            {benVaults.data?.map((vid) => (
              <ClaimCard key={vid.toString()} vaultId={vid} beneficiary={wallet.address!} onTx={handleClaim} activeTx={txMsg} />
            ))}
          </div>
        </Section>
      )}

      <Section title="Open shared vault link by ID" description="If an owner shared a Vault ID with you, enter it here.">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (/^\d+$/.test(lookupId.trim()) && Number(lookupId.trim()) > 0) {
              navigate(`/claim/${lookupId.trim()}`);
            }
          }}
        >
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="claim-vault-id">Vault ID</Label>
            <Input id="claim-vault-id" inputMode="numeric" placeholder="1" value={lookupId} onChange={(e) => setLookupId(e.target.value)} />
          </div>
          <Button type="submit" disabled={!/^\d+$/.test(lookupId.trim()) || Number(lookupId.trim()) <= 0}>Check vault</Button>
        </form>
      </Section>
    </div>
  );
}
