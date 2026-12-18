import { resolveSettings } from './defaults';
import type { EstimatingSettings, ItemComponent, Material, PressType } from './types';

/**
 * The "Support & Impression" sheet of a component: how many sheets it needs (with the three wastes), what the stock costs,
 * and the press time, clicks and cost. Every number that can be typed is automatic until someone types one.
 * This is the component's own costing sheet: the item's price still comes from the base model plus the extras.
 */

const fin = (n: number) => (Number.isFinite(n) ? n : 0);
const r2 = (n: number) => Math.round(fin(n) * 100) / 100;
const IN_PER_MM = 1 / 25.4;

export interface PrintCalc {
  /** Purchase sheet, inches (0 when unknown). */
  buy: { h: number; w: number };
  autoBase: number;
  base: number;
  autoMet: number;
  met: number;
  autoRun: number;
  run: number;
  finish: number;
  /** Sheets to print, wastes included. */
  final: number;
  /** Sheets to buy (cut into `pieces` print sheets each, rounded to cartons when asked). */
  buyQty: number;
  /** Share of the print sheet covered by the pieces (%). */
  surfacePct: number;
  autoUnitPrice: number;
  unitPrice: number;
  marginPct: number;
  cost: number;
  sell: number;
  // press
  process: PressType | 'none';
  passes: number;
  colors: number;
  clicks: number;
  autoSpeed: number;
  speed: number;
  efficiency: number;
  minHours: number;
  makeReadyH: number;
  runH: number;
  totalH: number;
  inkCost: number;
  inkSell: number;
  printCost: number;
  printSell: number;
}

export const marginSell = (cost: number, pct: number) => (pct >= 90 ? cost : r2(cost / (1 - pct / 100)));

export function componentPrint(c: ItemComponent, qty: number, material: Material | undefined, settings: EstimatingSettings): PrintCalc {
  const rs = resolveSettings(settings) as Required<EstimatingSettings>;
  const process = c.printProcess;
  const pr = process === 'none' ? undefined : rs.pressRates[process];
  const colors = process === 'none' ? 0 : Math.max(0, Math.round(c.inksFront) || 0) + Math.max(0, Math.round(c.inksBack) || 0);
  const passes = pr && process !== 'digital' ? Math.max(1, Math.ceil(Math.max(c.inksFront, c.inksBack, 1) / Math.max(1, pr.units))) : 1;

  const units = Math.max(0, qty) * (c.share ?? 1) * Math.max(1, c.sets);
  const ups = Math.max(1, c.ups);
  const autoBase = Math.ceil((units * Math.max(1, c.forms)) / ups);
  const base = Math.max(0, Math.round(c.baseQty ?? autoBase));

  const lots = Math.max(1, c.lots);
  const autoMet = pr && colors > 0 ? Math.round(colors * pr.makeReadySheetsPerColor * lots) : 0;
  const met = Math.max(0, Math.round(c.wasteMet ?? autoMet));
  const step = rs.wasteCurve.find((w) => base <= w.upToQty) ?? rs.wasteCurve[rs.wasteCurve.length - 1];
  const autoRun = Math.ceil((base * (step?.pct ?? 0)) / 100);
  const run = Math.max(0, Math.round(c.wasteRun ?? autoRun));
  const finish = Math.max(0, Math.round(c.wasteFinish ?? 0));
  const final = base + met + run + finish;

  const pieces = Math.max(1, Math.round(c.pieces ?? 1));
  let buyQty = Math.ceil(final / pieces);
  const carton = Math.max(0, Math.round(c.perCarton ?? 0));
  if (c.roundCarton && !c.breakCarton && carton > 0) buyQty = Math.ceil(buyQty / carton) * carton;

  const wMm = material?.sheetWidthMm && material.sheetWidthMm > 0 ? material.sheetWidthMm : rs.sheetWidthMm;
  const hMm = material?.sheetHeightMm && material.sheetHeightMm > 0 ? material.sheetHeightMm : rs.sheetHeightMm;
  const buy = { h: r2(fin(hMm) * IN_PER_MM), w: r2(fin(wMm) * IN_PER_MM) };
  const areaM2 = (fin(wMm) / 1000) * (fin(hMm) / 1000);
  const autoUnitPrice = material ? r2(fin(material.bcUnitCost ?? material.costPerM2 * areaM2) * 100) / 100 : 0;
  const unitPrice = c.unitPrice ?? autoUnitPrice;
  const marginPct = c.marginPct ?? rs.defaultMarginPct;
  const cost = r2(buyQty * unitPrice);
  const sell = marginSell(cost, marginPct);

  const bleed = c.bleed ? c.bleedIn : 0;
  const pieceArea = (c.open.h + 2 * bleed) * (c.open.w + 2 * bleed);
  const sheetArea = c.printSize.h * c.printSize.w;
  const surfacePct = sheetArea > 0 && pieceArea > 0 ? Math.min(100, Math.round(((ups * pieceArea) / sheetArea) * 1000) / 10) : 0;

  const autoSpeed = pr?.sheetsPerHour ?? 0;
  const speed = c.speed ?? autoSpeed;
  const efficiency = c.efficiency ?? 100;
  const minHours = c.minHours ?? 0.5;
  const makeReadyH = pr && colors > 0 ? (colors * pr.makeReadyMinPerColor * lots) / 60 : 0;
  const runH = speed > 0 && efficiency > 0 ? final / (speed * (efficiency / 100)) : 0;
  const totalH = process === 'none' ? 0 : Math.max(minHours, runH + makeReadyH);
  const clicks = process === 'digital' ? final * colors : 0;
  const inkCost = pr && process !== 'digital' ? r2(final * colors * pr.inkPerSheetPerColor) : 0;
  const plates = pr && process !== 'digital' ? colors * pr.platePerColor * lots : 0;
  const printCost = pr ? r2(totalH * pr.hourlyRate + plates + (process === 'digital' ? clicks * pr.inkPerSheetPerColor : 0)) : 0;
  return {
    buy, autoBase, base, autoMet, met, autoRun, run, finish, final, buyQty, surfacePct, autoUnitPrice, unitPrice, marginPct, cost, sell,
    process, passes, colors, clicks, autoSpeed, speed, efficiency, minHours, makeReadyH, runH, totalH, inkCost, inkSell: marginSell(inkCost, marginPct), printCost, printSell: marginSell(printCost, marginPct),
  };
}
