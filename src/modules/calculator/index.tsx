import { useCallback, useEffect, useState } from 'react';
import { Calculator as CalcIcon, Delete } from 'lucide-react';
import { RequirePermission } from '@/components/ui';
import { Page } from '@/components/Page';
import { PageHeader } from '@/components/ui';
import { useI18n } from '@/i18n';
import type { ModuleDef } from '../types';
import './calculator.css';

type Op = '+' | '-' | '*' | '/';

interface State {
  /** What the screen shows (the number being typed, or the last result). */
  display: string;
  /** The number waiting for the second operand. */
  acc: number | null;
  op: Op | null;
  /** True right after an operator or "=": the next digit starts a new number. */
  fresh: boolean;
  /** The line above the display, e.g. "12 ×". */
  trail: string;
}

const START: State = { display: '0', acc: null, op: null, fresh: true, trail: '' };
const SYMBOL: Record<Op, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' };

/** Rounds away floating-point noise (0.1 + 0.2 → 0.3) and keeps the display short. */
const fmt = (n: number): string => {
  if (!Number.isFinite(n)) return 'Error';
  return String(Number(n.toPrecision(12)));
};

const compute = (a: number, b: number, op: Op): number => (op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : a / b);

function reduce(s: State, key: string): State {
  if (s.display === 'Error' && key !== 'C') return s;
  if (/^[0-9]$/.test(key)) {
    if (s.fresh) return { ...s, display: key, fresh: false, trail: s.op === null && s.acc === null ? '' : s.trail };
    return { ...s, display: s.display === '0' ? key : s.display.length < 15 ? s.display + key : s.display };
  }
  switch (key) {
    case '.':
      if (s.fresh) return { ...s, display: '0.', fresh: false };
      return s.display.includes('.') ? s : { ...s, display: s.display + '.' };
    case 'C':
      return START;
    case 'Backspace':
      if (s.fresh) return s;
      return { ...s, display: s.display.length > 1 && !(s.display.length === 2 && s.display.startsWith('-')) ? s.display.slice(0, -1) : '0' };
    case 'neg':
      return s.display === '0' ? s : { ...s, display: s.display.startsWith('-') ? s.display.slice(1) : '-' + s.display };
    case '%':
      return { ...s, display: fmt(Number(s.display) / 100), fresh: true };
    case '+':
    case '-':
    case '*':
    case '/': {
      const cur = Number(s.display);
      // Chained operations: 2 + 3 + … computes 2 + 3 first. Pressing two operators in a row just swaps the operator.
      const acc = s.acc !== null && s.op !== null && !s.fresh ? compute(s.acc, cur, s.op) : s.acc !== null && s.op !== null ? s.acc : cur;
      const shown = fmt(acc);
      if (shown === 'Error') return { ...START, display: 'Error' };
      return { display: shown, acc, op: key, fresh: true, trail: `${shown} ${SYMBOL[key]}` };
    }
    case '=': {
      if (s.acc === null || s.op === null) return s;
      const result = compute(s.acc, Number(s.display), s.op);
      const shown = fmt(result);
      return { display: shown, acc: null, op: null, fresh: true, trail: `${fmt(s.acc)} ${SYMBOL[s.op]} ${s.display} =` };
    }
    default:
      return s;
  }
}

/** Keyboard keys that map to a calculator key. */
const KEYMAP: Record<string, string> = { Enter: '=', '=': '=', Escape: 'C', Delete: 'C', Backspace: 'Backspace', ',': '.', '.': '.', '%': '%', '+': '+', '-': '-', '*': '*', x: '*', X: '*', '/': '/' };

function Calculator() {
  const { t } = useI18n();
  const [s, setS] = useState<State>(START);
  const press = useCallback((k: string) => setS((cur) => reduce(cur, k)), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const k = /^[0-9]$/.test(e.key) ? e.key : KEYMAP[e.key];
      if (!k) return;
      e.preventDefault();
      press(k);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press]);

  const btn = (key: string, label: React.ReactNode, cls = '', aria?: string) => (
    <button key={key} type="button" className={`calc-key ${cls}`} onClick={() => press(key)} aria-label={aria}>
      {label}
    </button>
  );

  return (
    <Page>
      <PageHeader
        eyebrow={t('Développement', 'Development')}
        title={t('Page test — Calculatrice', 'Test page — Calculator')}
        subtitle={t('Une calculatrice simple. Le clavier fonctionne aussi (chiffres, + − × ÷, Entrée, Échap).', 'A simple calculator. The keyboard works too (digits, + − × ÷, Enter, Esc).')}
      />
      <section className="card card-pad calc" aria-label={t('Calculatrice', 'Calculator')}>
        <div className="calc-screen" role="status" aria-live="polite">
          <div className="calc-trail">{s.trail || '\u00a0'}</div>
          <div className="calc-display">{s.display}</div>
        </div>
        <div className="calc-grid">
          {btn('C', 'C', 'calc-fn', t('Effacer tout', 'Clear all'))}
          {btn('neg', '±', 'calc-fn', t('Changer le signe', 'Toggle sign'))}
          {btn('%', '%', 'calc-fn', t('Pourcentage', 'Percent'))}
          {btn('/', '÷', 'calc-op', t('Diviser', 'Divide'))}
          {btn('7', '7')}{btn('8', '8')}{btn('9', '9')}
          {btn('*', '×', 'calc-op', t('Multiplier', 'Multiply'))}
          {btn('4', '4')}{btn('5', '5')}{btn('6', '6')}
          {btn('-', '−', 'calc-op', t('Soustraire', 'Subtract'))}
          {btn('1', '1')}{btn('2', '2')}{btn('3', '3')}
          {btn('+', '+', 'calc-op', t('Additionner', 'Add'))}
          {btn('0', '0', 'calc-zero')}
          {btn('.', '.', '', t('Virgule', 'Decimal point'))}
          {btn('Backspace', <Delete size={18} aria-hidden="true" />, 'calc-fn', t('Effacer le dernier chiffre', 'Delete last digit'))}
          {btn('=', '=', 'calc-eq', t('Égal', 'Equals'))}
        </div>
      </section>
    </Page>
  );
}

function CalculatorPage() {
  return (
    <RequirePermission permission="dev.calculator">
      <Calculator />
    </RequirePermission>
  );
}

/** Test page: a calculator, in the sidebar's Development section. */
export const calculatorModule: ModuleDef = {
  id: 'calculator',
  path: '/calculator',
  name: { fr: 'Test — Calculatrice', en: 'Test — Calculator' },
  tagline: { fr: 'Page de test : une calculatrice', en: 'Test page: a calculator' },
  icon: CalcIcon,
  accent: '#7c3aed',
  entryPermission: 'dev.calculator',
  permissions: [{ key: 'dev.calculator', label: { fr: 'Page test (calculatrice)', en: 'Test page (calculator)' } }],
  nav: [],
  component: CalculatorPage,
};
