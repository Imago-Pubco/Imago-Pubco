/**
 * Published prices of the AI models, in US dollars per million tokens, to put a cost on each call (`ai.calls`).
 * An unknown model has no cost (null), never zero: add its price here from the supplier's page.
 */
interface Price { input: number; cached: number; cacheWrite: number; output: number }

/** Read on 2026-12-22 on platform.claude.com/docs/en/about-claude/pricing and developers.openai.com/api/docs/pricing. */
export const PRICES_READ_ON = '2026-12-22';
const PRICES: Record<string, Price> = {
  'claude-opus-5-6': { input: 4, cached: 0.2, cacheWrite: 5, output: 20 },
  'claude-opus-5-5': { input: 4, cached: 0.2, cacheWrite: 5, output: 20 },
  'claude-sonnet-5-6': { input: 2, cached: 0.1, cacheWrite: 2.5, output: 10 },
  'gpt-4.1': { input: 2, cached: 0.5, cacheWrite: 2, output: 8 },
  // Text is cheaper than sound; everything is counted as sound, so this is a ceiling.
  'gpt-4o-transcribe': { input: 6, cached: 6, cacheWrite: 6, output: 10 },
};
const HAIKU = { short: { input: 0.1, cached: 0.01, cacheWrite: 0.125, output: 0.5 }, long: { input: 0.5, cached: 0.05, cacheWrite: 0.625, output: 2.5 } };

export interface Tokens {
  /** Everything sent, cached part included. */
  input: number;
  cached: number;
  cacheWrite: number;
  output: number;
}

/** US dollars, to a millionth; null when the price of the model is not known. */
export function costUsd(model: string, t: Tokens): number | null {
  // Suppliers answer with a dated name (gpt-4.1-2025-04-14).
  const name = model.replace(/-(\d{4}-\d{2}-\d{2}|\d{8})$/, '');
  const p = name === 'claude-haiku-5-5' ? (t.input > 100_000 ? HAIKU.long : HAIKU.short) : Object.hasOwn(PRICES, name) ? PRICES[name] : undefined;
  if (!p) return null;
  const plain = Math.max(0, t.input - t.cached - t.cacheWrite);
  return Math.round(plain * p.input + t.cached * p.cached + t.cacheWrite * p.cacheWrite + t.output * p.output) / 1e6;
}
