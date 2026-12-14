import { Minus, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatQuantity } from '../lib/format';

interface QuantityStepperProps {
  quantity: number;
  step: number;
  max: number;
  label: string;
  onChange: (quantity: number) => void;
}

export function QuantityStepper({ quantity, step, max, label, onChange }: QuantityStepperProps) {
  const [draft, setDraft] = useState(formatQuantity(quantity));

  useEffect(() => {
    setDraft(formatQuantity(quantity));
  }, [quantity]);

  const commit = () => {
    const parsed = Number(draft.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) {
      onChange(parsed);
    } else {
      setDraft(formatQuantity(quantity));
    }
  };

  return (
    <div className="flex items-center rounded-xl border border-line bg-canvas/60">
      <button
        type="button"
        onClick={() => onChange(Math.max(step, quantity - step))}
        aria-label={`Disminuir cantidad de ${label}`}
        className="flex h-9 w-9 items-center justify-center rounded-l-xl text-muted transition-colors hover:bg-panel-soft hover:text-ink"
      >
        <Minus size={14} aria-hidden="true" />
      </button>
      <input
        aria-label={`Cantidad de ${label}`}
        value={draft}
        inputMode="decimal"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          }
        }}
        className="tabular h-9 w-12 border-x border-line bg-transparent px-1 text-center text-xs font-semibold text-ink outline-none focus:bg-panel-soft"
      />
      <button
        type="button"
        onClick={() => onChange(Math.min(max, quantity + step))}
        aria-label={`Aumentar cantidad de ${label}`}
        className="flex h-9 w-9 items-center justify-center rounded-r-xl text-muted transition-colors hover:bg-panel-soft hover:text-ink"
      >
        <Plus size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
