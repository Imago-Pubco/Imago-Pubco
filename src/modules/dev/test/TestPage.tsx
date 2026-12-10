import { useState } from 'react';
import './test.css';

type Op = '+' | '−' | '×' | '÷';

function compute(a: number, b: number, op: Op): number {
  switch (op) {
    case '+':
      return a + b;
    case '−':
      return a - b;
    case '×':
      return a * b;
    case '÷':
      return b === 0 ? NaN : a / b;
  }
}

/** Round away floating-point noise (0.1 + 0.2 → 0.3) and show "Erreur" for division by zero. */
function format(n: number): string {
  if (!Number.isFinite(n)) return 'Erreur';
  return String(Number.parseFloat(n.toPrecision(12)));
}

/** Development test page: a simple calculator on a red background. */
export function TestPage() {
  const [display, setDisplay] = useState('0');
  const [stored, setStored] = useState<number | null>(null);
  const [op, setOp] = useState<Op | null>(null);
  const [fresh, setFresh] = useState(true); // next digit starts a new number

  const digit = (d: string) => {
    if (display === 'Erreur' || fresh) {
      setDisplay(d === '.' ? '0.' : d);
      setFresh(false);
      return;
    }
    if (d === '.' && display.includes('.')) return;
    setDisplay(display === '0' && d !== '.' ? d : display + d);
  };

  const operator = (next: Op) => {
    const current = Number(display);
    if (stored !== null && op && !fresh) {
      const result = compute(stored, current, op);
      setDisplay(format(result));
      setStored(Number.isFinite(result) ? result : null);
    } else {
      setStored(current);
    }
    setOp(next);
    setFresh(true);
  };

  const equals = () => {
    if (stored === null || !op) return;
    setDisplay(format(compute(stored, Number(display), op)));
    setStored(null);
    setOp(null);
    setFresh(true);
  };

  const clear = () => {
    setDisplay('0');
    setStored(null);
    setOp(null);
    setFresh(true);
  };

  const toggleSign = () => display !== '0' && display !== 'Erreur' && setDisplay(display.startsWith('-') ? display.slice(1) : '-' + display);
  const percent = () => display !== 'Erreur' && setDisplay(format(Number(display) / 100));

  const keys: { label: string; onClick: () => void; kind?: 'fn' | 'op' | 'wide' }[] = [
    { label: 'C', onClick: clear, kind: 'fn' },
    { label: '±', onClick: toggleSign, kind: 'fn' },
    { label: '%', onClick: percent, kind: 'fn' },
    { label: '÷', onClick: () => operator('÷'), kind: 'op' },
    ...['7', '8', '9'].map((d) => ({ label: d, onClick: () => digit(d) })),
    { label: '×', onClick: () => operator('×'), kind: 'op' as const },
    ...['4', '5', '6'].map((d) => ({ label: d, onClick: () => digit(d) })),
    { label: '−', onClick: () => operator('−'), kind: 'op' as const },
    ...['1', '2', '3'].map((d) => ({ label: d, onClick: () => digit(d) })),
    { label: '+', onClick: () => operator('+'), kind: 'op' as const },
    { label: '0', onClick: () => digit('0'), kind: 'wide' as const },
    { label: '.', onClick: () => digit('.') },
    { label: '=', onClick: equals, kind: 'op' as const },
  ];

  return (
    <div className="dev-test">
      <div className="dev-calc">
        <div className="dev-calc-display" aria-live="polite">
          <span className="dev-calc-pending">{stored !== null && op ? `${format(stored)} ${op}` : ''}</span>
          <span className="dev-calc-value">{display}</span>
        </div>
        <div className="dev-calc-keys">
          {keys.map((k) => (
            <button
              key={k.label}
              type="button"
              className={`dev-calc-key${k.kind ? ` dev-calc-key--${k.kind}` : ''}${k.kind === 'op' && op === k.label && fresh ? ' is-active' : ''}`}
              onClick={k.onClick}
            >
              {k.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
