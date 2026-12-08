import { useState } from 'react';

type Op = '+' | '−' | '×' | '÷';

function compute(a: number, b: number, op: Op): number {
  switch (op) {
    case '+': return a + b;
    case '−': return a - b;
    case '×': return a * b;
    case '÷': return b === 0 ? NaN : a / b;
  }
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return 'Erreur';
  return String(parseFloat(n.toPrecision(12)));
}

/** Simple four-operation calculator. */
export function Calculator() {
  const [display, setDisplay] = useState('0');
  const [acc, setAcc] = useState<number | null>(null);
  const [op, setOp] = useState<Op | null>(null);
  const [fresh, setFresh] = useState(true);

  const digit = (d: string) => {
    if (display === 'Erreur') { setDisplay(d); setFresh(false); return; }
    if (d === '.' && !fresh && display.includes('.')) return;
    setDisplay(fresh ? (d === '.' ? '0.' : d) : display === '0' && d !== '.' ? d : display + d);
    setFresh(false);
  };

  const operate = (next: Op) => {
    const cur = parseFloat(display);
    if (Number.isNaN(cur)) return;
    const result = acc !== null && op && !fresh ? compute(acc, cur, op) : cur;
    setAcc(Number.isFinite(result) ? result : null);
    setDisplay(fmt(result));
    setOp(next);
    setFresh(true);
  };

  const equals = () => {
    if (acc === null || !op) return;
    const result = compute(acc, parseFloat(display), op);
    setDisplay(fmt(result));
    setAcc(null);
    setOp(null);
    setFresh(true);
  };

  const clear = () => { setDisplay('0'); setAcc(null); setOp(null); setFresh(true); };
  const negate = () => { if (display !== '0' && display !== 'Erreur') setDisplay(display.startsWith('-') ? display.slice(1) : '-' + display); };
  const percent = () => { const n = parseFloat(display); if (!Number.isNaN(n)) setDisplay(fmt(n / 100)); };

  const btn: React.CSSProperties = {
    height: 56, fontSize: 20, border: 'none', borderRadius: 10, cursor: 'pointer',
    background: 'rgba(255,255,255,.18)', color: '#fff',
  };
  const opBtn: React.CSSProperties = { ...btn, background: '#fff', color: '#d9202a', fontWeight: 700 };

  const keys: [string, () => void, React.CSSProperties?][] = [
    ['C', clear], ['±', negate], ['%', percent], ['÷', () => operate('÷'), opBtn],
    ['7', () => digit('7')], ['8', () => digit('8')], ['9', () => digit('9')], ['×', () => operate('×'), opBtn],
    ['4', () => digit('4')], ['5', () => digit('5')], ['6', () => digit('6')], ['−', () => operate('−'), opBtn],
    ['1', () => digit('1')], ['2', () => digit('2')], ['3', () => digit('3')], ['+', () => operate('+'), opBtn],
    ['0', () => digit('0'), { ...btn, gridColumn: 'span 2' }], ['.', () => digit('.')], ['=', equals, opBtn],
  ];

  return (
    <div style={{ width: 300, padding: 16, borderRadius: 16, background: 'rgba(0,0,0,.25)' }}>
      <div
        aria-live="polite"
        style={{ textAlign: 'right', fontSize: 40, padding: '8px 4px 16px', overflow: 'hidden', fontVariantNumeric: 'tabular-nums' }}
      >
        {display}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
        {keys.map(([label, onClick, style]) => (
          <button key={label} type="button" onClick={onClick} style={style ?? btn}>{label}</button>
        ))}
      </div>
    </div>
  );
}
