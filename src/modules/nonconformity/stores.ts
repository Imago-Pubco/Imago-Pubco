/** Reading and writing reports. With the server, its routes decide; in development the same rules (model.ts) run in the browser. */
import { useCallback, useEffect, useState } from 'react';
import { resizeImage } from '@/components/richtext/images';
import { API_MODE, api, collection, uid } from '@/data/db';
import { fileUrl, uploadFile } from '@/modules/sales/stores';
import { lossUnits, type OpPlan } from '@/modules/workorders/actualCost';
import type { FileOp } from '@/modules/workorders/fromEstimate';
import { workOrders } from '@/modules/workorders/stores';
import { changeReport, checkJob, newReport, stepOf, type JobOp, type NcAct, type NcDetails, type NcPatch, type NcPhoto, type Nonconformity } from './model';

export const nonconformities = collection<Nonconformity>('dev.nonconformities');
const now = () => new Date().toISOString();

async function store(n: Nonconformity) {
  if (await nonconformities.get(n.id)) await nonconformities.update(n.id, n);
  else await nonconformities.insert(n);
  return n;
}

export async function createReport(d: NcDetails, by: string): Promise<Nonconformity> {
  if (API_MODE) return api('/nc/reports', { method: 'POST', body: d });
  return store(newReport(await nonconformities.list(), await workOrders.list(), uid('nc_'), d, by, now()));
}

export async function updateReport(id: string, patch: NcPatch, act: NcAct | undefined, note: string, by: string): Promise<Nonconformity> {
  if (API_MODE) return api(`/nc/reports/${encodeURIComponent(id)}`, { method: 'POST', body: { patch, act, note } });
  const cur = await nonconformities.get(id);
  if (!cur) throw new Error('Cette non-conformité n’existe plus. / This nonconformity no longer exists.');
  return store(changeReport(await nonconformities.list(), await workOrders.list(), cur, patch, act, note, by, now()));
}

export async function deleteReport(id: string): Promise<void> {
  if (API_MODE) await api(`/nc/reports/${encodeURIComponent(id)}`, { method: 'DELETE' });
  else await nonconformities.remove(id);
}

/** The item an operation belongs to: its quantity, and what its operations cost, in the order of the file. */
export interface JobItem {
  qty: number;
  plans: OpPlan[];
}

/** What a waste recorded on an operation says to the 5% rule. A step without its own quantity is judged on the job's, with no planned extra. */
export const jobOpOf = (o: FileOp, item: JobItem, rejects: number | undefined): JobOp => ({
    opKey: o.key, opLabel: o.label, step: stepOf({ label: o.label, family: o.detail?.family, external: o.external }),
    qtyIn: o.detail ? o.detail.units + o.detail.waste : item.qty, extraQty: o.detail?.waste ?? 0, rejects: rejects ?? 0, lossUnit: lossUnits(item.plans, o.key),
  });

/** After a waste is recorded: the report it raised or concerns, or null. */
export async function checkJobOp(workOrderId: string, op: JobOp, by: string): Promise<Nonconformity | null> {
  if (API_MODE) return (await api<{ report: Nonconformity | null }>('/nc/job-check', { method: 'POST', body: { workOrderId, ...op } })).report;
  const job = await workOrders.get(workOrderId);
  if (!job) return null;
  const out = checkJob(await nonconformities.list(), job, op, by, now());
  if (out.removeId) await nonconformities.remove(out.removeId);
  if (out.save) await store(out.save);
  return out.report;
}

/** The reports of one production file, kept up to date. */
export function useJobReports(workOrderId: string): Nonconformity[] {
  const [rows, setRows] = useState<Nonconformity[]>([]);
  const load = useCallback(() => {
    const list = API_MODE ? api<Nonconformity[]>(`/nc/job/${encodeURIComponent(workOrderId)}`) : nonconformities.list().then((l) => l.filter((n) => n.workOrderId === workOrderId));
    list.then(setRows, () => setRows([]));
  }, [workOrderId]);
  useEffect(() => {
    load();
    return nonconformities.subscribe(load);
  }, [load]);
  return rows;
}

/** Address of a photo (development: kept in this browser). */
export const photoUrl = (id: string) => (API_MODE ? `/api/nc/photos/${encodeURIComponent(id)}` : fileUrl(id));

/** Resizes a photo, then stores it. */
export async function uploadPhoto(file: File): Promise<NcPhoto> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error(`${file.name} : JPEG, PNG, WebP`);
  const blob = await resizeImage(file);
  if (!API_MODE) return { id: await uploadFile(new File([blob], file.name, { type: blob.type })), name: file.name };
  const res = await fetch('/api/nc/photos', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': blob.type, 'X-Imago': '1', Accept: 'application/json' },
    body: blob,
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!res.ok || !body.id) throw new Error(body.error || `${file.name} (${res.status})`);
  return { id: body.id, name: file.name.slice(0, 200) };
}
