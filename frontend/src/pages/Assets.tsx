import { useState } from "react";
import { getAddress, isAddress } from "ethers";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { AddressLink, EmptyState, ErrorBlock, LoadingBlock, Notice, PageHeader, Section } from "@/components/common/parts";
import { VaultFrame, type VaultCtx } from "@/components/common/VaultFrame";
import { useSignerContracts, useTxFlow } from "@/components/tx/tx";
import { erc20At, type TokenView } from "@/contracts/vault";
import { useClaimStatus, useFactory, useReadProvider } from "@/hooks/data";
import { describeError } from "@/utils/errors";
import { formatUnitsStr, parseUnitsStr, sameAddress, shortAddress } from "@/utils/format";
import { STAGE } from "@/utils/stage";
import { useWallet } from "@/wallet/WalletContext";

const ZERO = "0x0000000000000000000000000000000000000000";

export default function Assets() {
  return <VaultFrame>{(ctx) => <Page {...ctx} />}</VaultFrame>;
}

const statusLabel = (t: TokenView, executed: boolean) => (!executed ? (t.allowlisted ? "Allowlisted" : "Not allowlisted") : t.status === 1 ? "Snapshotted" : t.status === 2 ? "FAILED" : "Not in snapshot");

function Page(ctx: VaultCtx) {
  const { model, viewer, readOnly } = ctx;
  const tx = useTxFlow();
  const c = useSignerContracts();
  const wallet = useWallet();
  const provider = useReadProvider();
  const addr = model.address;
  const executed = model.executed;
  const configurable = viewer.isOwner && !readOnly && (model.stage === STAGE.ACTIVE || model.stage === STAGE.WARNING);
  const canDepositOrWithdrawOwner = !readOnly && !executed;

  // ---- deposits
  const [ethIn, setEthIn] = useState("");
  const ethWei = parseUnitsStr(ethIn, 18);
  const depositEth = () => {
    if (ethWei === null || ethWei === 0n) return;
    tx.start({
      title: "Deposit ETH", to: addr,
      details: [{ label: "Amount", value: `${formatUnitsStr(ethWei, 18, 18)} ETH` }],
      consequences: ["Sends ETH to the vault. Until the vault is finalized, only the owner can withdraw it.", "If the vault is finalized, this ETH is included in the snapshot taken at that moment."],
      estimate: async () => (await c.signer()).estimateGas({ to: addr, value: ethWei }),
      send: async () => (await c.signer()).sendTransaction({ to: addr, value: ethWei }),
    });
  };

  const allowlisted = model.tokens.filter((t) => t.allowlisted);
  const [depToken, setDepToken] = useState("");
  const [depAmt, setDepAmt] = useState("");
  const selDep = allowlisted.find((t) => sameAddress(t.address, depToken)) ?? allowlisted[0];
  const depUnits = selDep ? parseUnitsStr(depAmt, selDep.decimals) : null;

  const depositToken = async () => {
    if (!selDep || depUnits === null || depUnits === 0n || !viewer.address || !provider) return;
    const deposit = () =>
      tx.start({
        title: `Deposit ${selDep.symbol}`, to: addr,
        details: [{ label: "Token", value: <AddressLink address={selDep.address} label={`${selDep.symbol} (${shortAddress(selDep.address)})`} /> }, { label: "Amount", value: `${formatUnitsStr(depUnits, selDep.decimals, selDep.decimals)} ${selDep.symbol}` }],
        consequences: ["Moves tokens from your wallet into the vault.", "Rejected if the token delivers a different amount than requested (for example a token with transfer fees)."],
        estimate: async () => (await c.vault(addr)).depositToken.estimateGas(selDep.address, depUnits),
        send: async () => (await c.vault(addr)).depositToken(selDep.address, depUnits),
      });
    const allowance = await erc20At(provider, selDep.address).allowance(viewer.address, addr);
    if (allowance >= depUnits) return deposit();
    tx.start({
      title: `Approve ${selDep.symbol} for this vault`, to: selDep.address,
      details: [{ label: "Spender", value: <AddressLink address={addr} /> }, { label: "Amount approved", value: `${formatUnitsStr(depUnits, selDep.decimals, selDep.decimals)} ${selDep.symbol}` }],
      consequences: ["Allows this vault to pull exactly this amount from your wallet. No unlimited approval is requested.", "A second transaction (the deposit itself) follows."],
      estimate: async () => (await c.erc20(selDep.address)).approve.estimateGas(addr, depUnits),
      send: async () => (await c.erc20(selDep.address)).approve(addr, depUnits),
      onConfirmed: () => deposit(),
    });
  };

  // ---- withdrawals (owner, before execution)
  const [wEth, setWEth] = useState("");
  const wEthWei = parseUnitsStr(wEth, 18);
  const [wTokenAddr, setWTokenAddr] = useState("");
  const [wTokenAmt, setWTokenAmt] = useState("");
  const wTokenMeta = model.tokens.find((t) => sameAddress(t.address, wTokenAddr)) ?? model.tokens[0];
  const wTokenUnits = wTokenMeta ? parseUnitsStr(wTokenAmt, wTokenMeta.decimals) : null;

  const withdrawEth = () => {
    if (wEthWei === null || wEthWei === 0n) return;
    tx.start({
      title: "Withdraw ETH", to: addr,
      details: [{ label: "Amount", value: `${formatUnitsStr(wEthWei, 18, 18)} ETH` }, { label: "Recipient", value: "You (the owner)" }],
      consequences: ["Pays the owner's own address. Withdrawals do not count as a check-in.", "Possible only until the vault is finalized."],
      estimate: async () => (await c.vault(addr)).withdrawETH.estimateGas(wEthWei),
      send: async () => (await c.vault(addr)).withdrawETH(wEthWei),
    });
  };
  const withdrawToken = () => {
    if (!wTokenMeta || wTokenUnits === null || wTokenUnits === 0n) return;
    tx.start({
      title: `Withdraw ${wTokenMeta.symbol}`, to: addr,
      details: [{ label: "Amount", value: `${formatUnitsStr(wTokenUnits, wTokenMeta.decimals, wTokenMeta.decimals)} ${wTokenMeta.symbol}` }, { label: "Recipient", value: "You (the owner)" }],
      consequences: ["Pays the owner's own address. Withdrawals do not count as a check-in."],
      estimate: async () => (await c.vault(addr)).withdrawToken.estimateGas(wTokenMeta.address, wTokenUnits),
      send: async () => (await c.vault(addr)).withdrawToken(wTokenMeta.address, wTokenUnits),
    });
  };

  // ---- allowlist
  const factory = useFactory(ctx.factory);
  const addable = (factory.data?.supportedTokens ?? []).filter((s) => !allowlisted.some((t) => sameAddress(t.address, s.address)));
  const addToken = (token: string, symbol: string) =>
    tx.start({
      title: `Allowlist ${symbol}`, to: addr,
      details: [{ label: "Token", value: <AddressLink address={token} /> }],
      consequences: ["The token must pass a balance check. At most 8 tokens per vault.", "At finalization every allowlisted token is snapshotted. A token that fails its balance check is permanently excluded and its balance is stranded."],
      estimate: async () => (await c.vault(addr)).addToken.estimateGas(token),
      send: async () => (await c.vault(addr)).addToken(token),
    });
  const removeToken = (t: TokenView) =>
    tx.start({
      title: `Remove ${t.symbol} from the allowlist`, to: addr, danger: true,
      details: [{ label: "Token", value: <AddressLink address={t.address} /> }],
      consequences: ["A removed token is not snapshotted. Withdraw its balance first, or it will be unclaimable after finalization."],
      estimate: async () => (await c.vault(addr)).removeToken.estimateGas(t.address),
      send: async () => (await c.vault(addr)).removeToken(t.address),
    });

  return (
    <div className="space-y-6">
      <PageHeader title="Assets" description="ETH and a curated list of ERC-20 tokens. Balances are read live from the chain. After finalization, only the stored snapshot matters." />

      <Section title="Balances">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-muted-foreground"><tr><th className="py-2 pr-3">Asset</th><th className="pr-3">Live balance</th>{executed && <th className="pr-3">Snapshot</th>}<th>Status</th></tr></thead>
            <tbody>
              <tr className="border-t border-border"><td className="py-2 pr-3">ETH</td><td className="pr-3">{formatUnitsStr(model.ethBalance, 18)}</td>{executed && <td className="pr-3">{formatUnitsStr(model.ethSnapshot, 18)}</td>}<td>—</td></tr>
              {model.tokens.map((t) => (
                <tr key={t.address} className="border-t border-border">
                  <td className="py-2 pr-3"><AddressLink address={t.address} label={t.symbol} /></td>
                  <td className="pr-3">{formatUnitsStr(t.balance, t.decimals)}</td>
                  {executed && <td className="pr-3">{t.status === 1 ? formatUnitsStr(t.snapshot, t.decimals) : "—"}</td>}
                  <td className={t.status === 2 ? "font-medium text-destructive" : ""}>{statusLabel(t, executed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {model.tokens.length === 0 && <p className="mt-3 text-sm text-muted-foreground">No tokens are allowlisted yet. Only ETH is accounted for until you add tokens below.</p>}
        {model.tokens.some((t) => t.status === 2) && <div className="mt-4"><Notice variant="destructive" title="Failed token snapshots">A token marked FAILED did not answer its balance check at finalization. Its balance in the vault cannot be claimed and is stranded permanently.</Notice></div>}
        {executed && <p className="mt-3 text-xs text-muted-foreground">Rounding dust, tokens sent after finalization and tokens that were not allowlisted cannot be claimed.</p>}
      </Section>

      {canDepositOrWithdrawOwner && (
        <Section title="Deposit">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="dep-eth">ETH amount</Label>
              <Input id="dep-eth" inputMode="decimal" placeholder="0.0" value={ethIn} onChange={(e) => setEthIn(e.target.value)} aria-invalid={ethIn !== "" && ethWei === null} />
              <Button disabled={ethWei === null || ethWei === 0n} onClick={depositEth}>Review ETH deposit</Button>
            </div>
            <div className="space-y-2">
              <Label htmlFor="dep-token">Token</Label>
              {allowlisted.length === 0 ? <p className="text-sm text-muted-foreground">Allowlist a token first.</p> : (
                <>
                  <select id="dep-token" className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm" value={selDep?.address} onChange={(e) => setDepToken(e.target.value)}>{allowlisted.map((t) => <option key={t.address} value={t.address}>{t.symbol}</option>)}</select>
                  <Input aria-label="Token amount" inputMode="decimal" placeholder="0.0" value={depAmt} onChange={(e) => setDepAmt(e.target.value)} aria-invalid={depAmt !== "" && depUnits === null} />
                  <Button disabled={depUnits === null || depUnits === 0n} onClick={() => void depositToken()}>Review token deposit</Button>
                </>
              )}
            </div>
          </div>
        </Section>
      )}

      {viewer.isOwner && canDepositOrWithdrawOwner && (
        <Section title="Withdraw (owner only)" description="Pays only your own address, and only until the vault is finalized.">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="w-eth">ETH amount</Label><Input id="w-eth" inputMode="decimal" value={wEth} onChange={(e) => setWEth(e.target.value)} /><Button variant="outline" disabled={wEthWei === null || wEthWei === 0n} onClick={withdrawEth}>Review ETH withdrawal</Button></div>
            <div className="space-y-2">
              <Label htmlFor="w-token">Token</Label>
              {model.tokens.length === 0 ? <p className="text-sm text-muted-foreground">No known tokens.</p> : (
                <>
                  <select id="w-token" className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm" value={wTokenMeta?.address} onChange={(e) => setWTokenAddr(e.target.value)}>{model.tokens.map((t) => <option key={t.address} value={t.address}>{t.symbol}</option>)}</select>
                  <Input aria-label="Token amount to withdraw" inputMode="decimal" value={wTokenAmt} onChange={(e) => setWTokenAmt(e.target.value)} />
                  <Button variant="outline" disabled={wTokenUnits === null || wTokenUnits === 0n} onClick={withdrawToken}>Review token withdrawal</Button>
                </>
              )}
            </div>
          </div>
        </Section>
      )}

      {viewer.isOwner && (
        <Section title="Supported tokens" description="Each factory has an immutable curated list. Rebasing and unusual tokens are not on it. Adding a token to the list needs a new factory.">
          {factory.isPending && <LoadingBlock label="Reading the factory's token list…" />}
          {factory.isError && <ErrorBlock message={describeError(factory.error)} />}
          {factory.data && factory.data.supportedTokens.length === 0 && <EmptyState title="This factory has no curated tokens">Only ETH is supported for vaults from this factory.</EmptyState>}
          <ul className="space-y-2 text-sm">
            {allowlisted.map((t) => <li key={t.address} className="flex items-center justify-between gap-3"><span><AddressLink address={t.address} label={t.symbol} /> <span className="text-muted-foreground">allowlisted</span></span>{configurable && <Button size="sm" variant="outline" onClick={() => removeToken(t)}>Remove</Button>}</li>)}
            {addable.map((t) => <li key={t.address} className="flex items-center justify-between gap-3"><span><AddressLink address={t.address} label={t.symbol} /> <span className="text-muted-foreground">available</span></span>{configurable && <Button size="sm" disabled={allowlisted.length >= 8} onClick={() => addToken(t.address, t.symbol)}>Allowlist</Button>}</li>)}
          </ul>
          {!configurable && <p className="mt-3 text-xs text-muted-foreground">The allowlist can only change while the vault is Active or in Warning.</p>}
        </Section>
      )}

      {executed && viewer.isBeneficiary && <Claims ctx={ctx} onStart={tx.start} />}
      {executed && !viewer.isBeneficiary && wallet.status === "connected" && <Notice>Only beneficiaries can claim from an executed vault.</Notice>}
      {tx.dialog}
    </div>
  );
}

function Claims({ ctx, onStart }: { ctx: VaultCtx; onStart: ReturnType<typeof useTxFlow>["start"] }) {
  const { model, viewer } = ctx;
  const claims = useClaimStatus(model, viewer.address);
  const c = useSignerContracts();
  const [other, setOther] = useState(false);
  const [dest, setDest] = useState("");
  const [again, setAgain] = useState("");
  const destOk = isAddress(dest) && dest.toLowerCase() === again.toLowerCase() && dest.toLowerCase() !== ZERO && !sameAddress(dest, model.address);

  const claim = (asset: "eth" | TokenView, amount: bigint) => {
    const label = asset === "eth" ? "ETH" : asset.symbol;
    const decimals = asset === "eth" ? 18 : asset.decimals;
    const recipient = other ? getAddress(dest) : viewer.address!;
    onStart({
      title: `Claim ${label}`, to: model.address,
      details: [{ label: "Amount", value: `${formatUnitsStr(amount, decimals, decimals)} ${label}` }, { label: "Paid to", value: other ? recipient : "Your connected wallet" }],
      consequences: ["One claim per asset. It cannot be repeated.", ...(other ? ["You are sending your share to a DIFFERENT address. Check it carefully: transfers cannot be reversed."] : [])],
      danger: other,
      estimate: async () => { const v = await c.vault(model.address); return asset === "eth" ? (other ? v.claimETHTo.estimateGas(recipient) : v.claimETH.estimateGas()) : (other ? v.claimTokenTo.estimateGas(asset.address, recipient) : v.claimToken.estimateGas(asset.address)); },
      send: async () => { const v = await c.vault(model.address); return asset === "eth" ? (other ? v.claimETHTo(recipient) : v.claimETH()) : (other ? v.claimTokenTo(asset.address, recipient) : v.claimToken(asset.address)); },
    });
  };

  return (
    <Section title="Your claims" description="Calculated from the snapshot taken at finalization. Only you can claim your share; choosing another destination does not change that.">
      {claims.isPending && <LoadingBlock label="Reading your entitlements…" />}
      {claims.isError && <ErrorBlock message={describeError(claims.error)} onRetry={() => void claims.refetch()} />}
      {claims.data && (
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={other} onChange={(e) => setOther(e.target.checked)} /> Send to a different address</label>
          {other && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1"><Label htmlFor="dest">Destination</Label><Input id="dest" className="font-mono" value={dest} onChange={(e) => setDest(e.target.value.trim())} /></div>
              <div className="space-y-1"><Label htmlFor="dest2">Re-enter destination</Label><Input id="dest2" className="font-mono" value={again} onChange={(e) => setAgain(e.target.value.trim())} aria-invalid={again !== "" && again.toLowerCase() !== dest.toLowerCase()} /></div>
            </div>
          )}
          <ul className="space-y-2 text-sm">
            <li className="flex items-center justify-between gap-3 border-b border-border pb-2"><span>ETH: {formatUnitsStr(claims.data.ethEntitlement, 18)}</span>{claims.data.ethClaimed ? <span className="text-muted-foreground">Claimed</span> : <Button size="sm" disabled={claims.data.ethEntitlement === 0n || (other && !destOk)} onClick={() => claim("eth", claims.data.ethEntitlement)}>{claims.data.ethEntitlement === 0n ? "Nothing to claim" : "Claim ETH"}</Button>}</li>
            {model.tokens.map((t, i) => {
              const st = claims.data.tokens[i];
              if (!st) return null;
              return (
                <li key={t.address} className="flex items-center justify-between gap-3 border-b border-border pb-2 last:border-0">
                  <span>{t.symbol}: {t.status === 1 ? formatUnitsStr(st.entitlement, t.decimals) : "—"}{t.status === 2 && <span className="ml-2 text-destructive">failed snapshot: cannot be claimed</span>}{t.status === 0 && <span className="ml-2 text-muted-foreground">not in snapshot</span>}</span>
                  {t.status === 1 && (st.claimed ? <span className="text-muted-foreground">Claimed</span> : <Button size="sm" disabled={st.entitlement === 0n || (other && !destOk)} onClick={() => claim(t, st.entitlement)}>{st.entitlement === 0n ? "Nothing to claim" : `Claim ${t.symbol}`}</Button>)}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Section>
  );
}
