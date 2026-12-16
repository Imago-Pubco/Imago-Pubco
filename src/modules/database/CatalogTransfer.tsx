import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { estOperations, workCentres } from '../estimating/stores';
import type { OperationDef, WorkCentre } from '../estimating/types';

/**
 * Moves the operations catalog and the work centres from one Imago to another (for example from a development browser to the
 * real server): a managed file with an Export on one side and an Import on the other. The file holds tariffs, so it stays out of git.
 */
interface CatalogFile {
  app: 'imago-catalogue';
  version: 1;
  exportedAt: string;
  operations: OperationDef[];
  workCentres: WorkCentre[];
}

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_ROWS = 5000;
const KINDS = ['internal', 'external'];
const UNITS = ['hour', 'unit', 'thousand', 'flat'];

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = 200): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_ROWS && v.every((x) => typeof x === 'string' && x.length <= 300);

/** Reads and checks a catalog file; the error says what is wrong and where. */
function parseCatalog(text: string, t: (fr: string, en: string) => string): { file: CatalogFile } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: t('Ce fichier n’est pas un fichier d’export Imago (JSON illisible).', 'This is not an Imago export file (unreadable JSON).') };
  }
  if (!isObj(raw) || raw.app !== 'imago-catalogue') return { error: t('Ce fichier n’est pas un export du catalogue Imago.', 'This is not an Imago catalog export.') };
  if (raw.version !== 1) return { error: t('Version de fichier inconnue : mets Imago à jour, ou refais l’export.', 'Unknown file version: update Imago, or export again.') };
  const operations = raw.operations;
  const centres = raw.workCentres;
  if (!Array.isArray(operations) || !Array.isArray(centres)) return { error: t('Le fichier ne contient pas de liste d’opérations ou de centres.', 'The file has no list of operations or centres.') };
  if (operations.length > MAX_ROWS || centres.length > MAX_ROWS) return { error: t('Fichier trop grand.', 'File too large.') };
  for (const [i, o] of operations.entries()) {
    const where = t(`Opération n° ${i + 1}`, `Operation #${i + 1}`);
    if (!isObj(o) || !str(o.id, 120) || !str(o.name) || !str(o.family)) return { error: `${where} : ${t('id, nom ou famille manquant.', 'missing id, name or family.')}` };
    if (!KINDS.includes(String(o.kind)) || !UNITS.includes(String(o.unit))) return { error: `${where} (${o.name}) : ${t('type ou unité invalide.', 'invalid type or unit.')}` };
    if (!num(o.rate) || !num(o.setup)) return { error: `${where} (${o.name}) : ${t('taux ou mise en route invalide.', 'invalid rate or set-up.')}` };
  }
  for (const [i, c] of centres.entries()) {
    const where = t(`Centre n° ${i + 1}`, `Centre #${i + 1}`);
    if (!isObj(c) || !str(c.id, 120) || !str(c.name)) return { error: `${where} : ${t('id ou nom manquant.', 'missing id or name.')}` };
    if (!strings(c.equipment) || !strings(c.operationIds)) return { error: `${where} (${c.name}) : ${t('liste de machines ou d’opérations invalide.', 'invalid list of machines or operations.')}` };
  }
  return { file: { app: 'imago-catalogue', version: 1, exportedAt: String(raw.exportedAt ?? ''), operations: operations as OperationDef[], workCentres: centres as WorkCentre[] } };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const key = (name: string) => name.trim().toLocaleLowerCase();

interface Plan {
  newOps: number;
  updOps: number;
  /** Operations of the server that the file does not have (deleted in "replace" mode). */
  extraOps: OperationDef[];
  newCentres: number;
  updCentres: number;
}

function planOf(file: CatalogFile, ops: OperationDef[], centres: WorkCentre[]): Plan {
  const byId = new Map(ops.map((o) => [o.id, o]));
  const inFile = new Set(file.operations.map((o) => o.id));
  const centreOf = (c: WorkCentre) => centres.find((x) => x.id === c.id) ?? centres.find((x) => key(x.name) === key(c.name));
  return {
    newOps: file.operations.filter((o) => !byId.has(o.id)).length,
    updOps: file.operations.filter((o) => byId.has(o.id) && !same(byId.get(o.id), o)).length,
    extraOps: ops.filter((o) => !inFile.has(o.id)),
    newCentres: file.workCentres.filter((c) => !centreOf(c)).length,
    updCentres: file.workCentres.filter((c) => centreOf(c)).length,
  };
}

/** Runs the tasks a few at a time (the server answers one row per request). */
async function inBatches(tasks: (() => Promise<unknown>)[], onStep: () => void) {
  for (let i = 0; i < tasks.length; i += 6) {
    await Promise.all(tasks.slice(i, i + 6).map((run) => run().then(onStep)));
  }
}

async function applyCatalog(file: CatalogFile, replace: boolean, onStep: () => void) {
  const ops = await estOperations.list();
  const centres = await workCentres.list();
  const byId = new Map(ops.map((o) => [o.id, o]));
  const tasks: (() => Promise<unknown>)[] = [];
  for (const o of file.operations) {
    if (byId.has(o.id)) {
      if (!same(byId.get(o.id), o)) tasks.push(() => estOperations.update(o.id, o));
    } else tasks.push(() => estOperations.insert(o));
  }
  const fileIds = new Set(file.operations.map((o) => o.id));
  const removed = replace ? ops.filter((o) => !fileIds.has(o.id)).map((o) => o.id) : [];
  for (const id of removed) tasks.push(() => estOperations.remove(id));

  // Work centres: matched by id, else by name. What the file assigns wins over what another centre had.
  const known = new Set([...ops.map((o) => o.id).filter((id) => !removed.includes(id)), ...fileIds]);
  const matched = new Set<string>();
  const fileEquipment = new Set(file.workCentres.flatMap((c) => c.equipment));
  const fileOps = new Set(file.workCentres.flatMap((c) => c.operationIds));
  for (const c of file.workCentres) {
    const target = centres.find((x) => x.id === c.id) ?? centres.find((x) => key(x.name) === key(c.name));
    const row: WorkCentre = { ...c, id: target?.id ?? c.id, operationIds: c.operationIds.filter((id) => known.has(id)) };
    if (target) {
      matched.add(target.id);
      if (!same(target, row)) tasks.push(() => workCentres.update(target.id, row));
    } else tasks.push(() => workCentres.insert(row));
  }
  for (const c of centres) {
    if (matched.has(c.id)) continue;
    const next = { equipment: c.equipment.filter((e) => !fileEquipment.has(e)), operationIds: c.operationIds.filter((id) => !fileOps.has(id) && !removed.includes(id)) };
    if (!same([c.equipment, c.operationIds], [next.equipment, next.operationIds])) tasks.push(() => workCentres.update(c.id, next));
  }
  await inBatches(tasks, onStep);
  return tasks.length;
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Export and Import buttons for the operations and work centres; shown to those who manage the catalog. */
export function CatalogTransfer() {
  const { t, fmtNum } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ file: CatalogFile; name: string; plan: Plan } | null>(null);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [steps, setSteps] = useState(0);
  const manage = can('estimating.catalog') || can('estimating.edit');
  if (!manage) return null;

  const exportFile = async () => {
    try {
      const file: CatalogFile = { app: 'imago-catalogue', version: 1, exportedAt: new Date().toISOString(), operations: await estOperations.list(), workCentres: await workCentres.list() };
      download(`imago-catalogue-${file.exportedAt.slice(0, 10)}.json`, JSON.stringify(file, null, 1));
      toast(t(`Exporté : ${file.operations.length} opérations, ${file.workCentres.length} centres.`, `Exported: ${file.operations.length} operations, ${file.workCentres.length} centres.`));
    } catch {
      toast(t('Export impossible.', 'Export failed.'), 'err');
    }
  };

  const pick = async (f?: File) => {
    if (!f) return;
    if (f.size > MAX_BYTES) return toast(t('Fichier trop grand (20 Mo max.).', 'File too large (20 MB max).'), 'err');
    const parsed = parseCatalog(await f.text(), t);
    if ('error' in parsed) return toast(parsed.error, 'err');
    try {
      setPending({ file: parsed.file, name: f.name, plan: planOf(parsed.file, await estOperations.list(), await workCentres.list()) });
      setReplace(false);
      setSteps(0);
    } catch {
      toast(t('Impossible de lire le catalogue actuel.', 'Could not read the current catalog.'), 'err');
    }
  };

  const run = async () => {
    if (!pending) return;
    if (replace && pending.plan.extraOps.length && !window.confirm(t(`Supprimer ${pending.plan.extraOps.length} opération(s) qui ne sont pas dans le fichier ? Cette action est définitive.`, `Delete ${pending.plan.extraOps.length} operation(s) that are not in the file? This cannot be undone.`))) return;
    setBusy(true);
    try {
      const n = await applyCatalog(pending.file, replace, () => setSteps((s) => s + 1));
      toast(t(`Importé (${n} changement(s)).`, `Imported (${n} change(s)).`));
      setPending(null);
    } catch {
      toast(t('Import interrompu : une partie des données est peut-être déjà chargée. Refais l’import pour terminer.', 'Import stopped: part of the data may already be loaded. Import again to finish.'), 'err');
    } finally {
      setBusy(false);
    }
  };

  const p = pending?.plan;
  return (
    <>
      <button className="btn btn-sm" onClick={exportFile} title={t('Enregistre les opérations et les centres de travail dans un fichier', 'Saves the operations and work centres to a file')}>
        <Download size={14} /> {t('Exporter', 'Export')}
      </button>
      <button className="btn btn-sm" onClick={() => input.current?.click()} title={t('Charge un fichier exporté d’un autre Imago', 'Loads a file exported from another Imago')}>
        <Upload size={14} /> {t('Importer', 'Import')}
      </button>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      <Modal
        open={!!pending}
        onClose={() => !busy && setPending(null)}
        title={t('Importer le catalogue', 'Import the catalog')}
        footer={
          <>
            <button className="btn" disabled={busy} onClick={() => setPending(null)}>{t('Annuler', 'Cancel')}</button>
            <button className="btn btn-primary" disabled={busy} onClick={run}>{busy ? t(`Import… ${steps}`, `Importing… ${steps}`) : t('Importer', 'Import')}</button>
          </>
        }
      >
        {pending && p && (
          <div className="ct-body">
            <p className="faint small">{pending.name}{pending.file.exportedAt && ` · ${t('exporté le', 'exported')} ${pending.file.exportedAt.slice(0, 10)}`}</p>
            <table className="table">
              <thead><tr><th /><th className="num">{t('Nouveaux', 'New')}</th><th className="num">{t('Mis à jour', 'Updated')}</th><th className="num">{t('Dans le fichier', 'In the file')}</th></tr></thead>
              <tbody>
                <tr><td>{t('Opérations', 'Operations')}</td><td className="num">{fmtNum(p.newOps)}</td><td className="num">{fmtNum(p.updOps)}</td><td className="num">{fmtNum(pending.file.operations.length)}</td></tr>
                <tr><td>{t('Centres de travail', 'Work centres')}</td><td className="num">{fmtNum(p.newCentres)}</td><td className="num">{fmtNum(p.updCentres)}</td><td className="num">{fmtNum(pending.file.workCentres.length)}</td></tr>
              </tbody>
            </table>
            <p className="faint small">{t('Les centres se retrouvent par leur nom : un centre qui existe déjà est mis à jour, sans doublon.', 'Centres are matched by name: a centre that already exists is updated, never duplicated.')}</p>
            <fieldset className="ct-mode" disabled={busy}>
              <label><input type="radio" checked={!replace} onChange={() => setReplace(false)} /> <span><strong>{t('Fusionner', 'Merge')}</strong> — {t('ajoute et met à jour, ne supprime rien.', 'adds and updates, deletes nothing.')}</span></label>
              <label><input type="radio" checked={replace} onChange={() => setReplace(true)} /> <span><strong>{t('Remplacer les opérations', 'Replace the operations')}</strong> — {t(`supprime aussi les ${fmtNum(p.extraOps.length)} opération(s) absentes du fichier.`, `also deletes the ${fmtNum(p.extraOps.length)} operation(s) missing from the file.`)}</span></label>
            </fieldset>
          </div>
        )}
      </Modal>
    </>
  );
}
