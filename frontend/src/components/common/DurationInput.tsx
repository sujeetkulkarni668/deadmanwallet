import { useState } from "react";
import { Input, Label } from "@/components/ui/input";

export type Unit = "days" | "hours" | "minutes" | "seconds";
const SECONDS: Record<Unit, number> = { days: 86_400, hours: 3_600, minutes: 60, seconds: 1 };

/** Pick the largest unit that divides the value exactly, so a stored value is shown without loss. */
export function bestUnit(seconds: number, allowed: Unit[]): { amount: string; unit: Unit } {
  for (const u of allowed) {
    if (seconds > 0 && seconds % SECONDS[u] === 0) return { amount: String(seconds / SECONDS[u]), unit: u };
  }
  const last = allowed[allowed.length - 1]!;
  return { amount: String(seconds / SECONDS[last]), unit: last };
}

interface Props {
  id: string;
  label: string;
  seconds: number;
  onChange: (seconds: number) => void;
  allowed: Unit[];
  disabled?: boolean;
  hint?: string;
}

export function DurationInput({ id, label, seconds, onChange, allowed, disabled, hint }: Props) {
  const initial = bestUnit(seconds, allowed);
  const [amount, setAmount] = useState(initial.amount);
  const [unit, setUnit] = useState<Unit>(initial.unit);

  const emit = (a: string, u: Unit) => {
    const n = Number(a);
    onChange(Number.isFinite(n) && n > 0 && Number.isInteger(n * SECONDS[u]) ? Math.round(n * SECONDS[u]) : 0);
  };

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input id={id} inputMode="decimal" value={amount} disabled={disabled} onChange={(e) => { setAmount(e.target.value); emit(e.target.value, unit); }} />
        <select
          aria-label={`${label} unit`}
          className="h-10 rounded-md border border-input bg-background px-2 text-sm"
          value={unit}
          disabled={disabled || allowed.length === 1}
          onChange={(e) => { const u = e.target.value as Unit; setUnit(u); emit(amount, u); }}
        >
          {allowed.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
