import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { uid } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal, useToast } from '@/components/ui';
import { estOperations } from '../estimating/stores';
import { machineOf } from '../estimating/machine';
import { UNIT_LABEL } from '../estimating/components/pickers';
import type { OperationDef, Press, WorkCentre } from '../estimating/types';
import { OperationEditor } from './OperationEditor';
import { SPEED_UNIT, marginOf } from './CatalogTabs';
import { CentreLogo } from './centreLook';

const dash = '—';

/**
 * Sheet of one machine: where it stands (work centre, press) and, for each operation that runs on it, the set-up
 * the estimate uses (speed, crew, rates, make-ready, times, formats, waste). A click on an operation opens its full sheet.
 */
export function MachineSheet({ machine, centre, ops, press, manage, onClose }: {
  machine: string | null;
  centre?: WorkCentre;
  /** Every operation of the catalog (the ones of this machine are picked here). */
  ops: OperationDef[];
  press?: Press;
  manage: boolean;
  onClose: () => void;
}) {
  const { t, fmtMoney, fmtNum } = useI18n();
  const toast = useToast();
  const [edit, setEdit] = useState<OperationDef | null>(null);
  const mine = machine ? ops.filter((o) => machineOf(o) === machine).sort((a, b) => a.family.localeCompare(b.family, undefined, { sensitivity: 'base' }) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })) : [];
  const families = [...new Set(mine.map((o) => o.family))];
  const photo = mine.find((o) => o.image)?.image;
  const external = mine.filter((o) => o.kind === 'external').length;
  const speedOf = (o: OperationDef) => (o.speed ? `${fmtNum(o.speed)} ${t(SPEED_UNIT[o.speedUnit ?? 'unit'])} / h` : dash);
  const size = (p?: { w: number; h: number }) => (p ? `${fmtNum(p.w, 2)} × ${fmtNum(p.h, 2)} po` : dash);
  /** The notes of an operation without the "Équipement : …" line, which is the machine name already shown. */
  const noteOf = (o: OperationDef) => (o.notes ?? '').split('\n').filter((l) => !/^\s*(Équipement|Equipement|Equipment)\s*:/i.test(l)).join('\n').trim();
  const notes = mine.map((o) => ({ o, text: noteOf(o) })).filter((x) => x.text);

  const save = async () => {
    if (!edit || !edit.name.trim() || !edit.family.trim()) return;
    if (await estOperations.get(edit.id)) await estOperations.update(edit.id, edit);
    else await estOperations.insert(edit);
    setEdit(null);
    toast(t('Enregistré', 'Saved'));
  };

  return (
    <>
      <Modal open={!!machine} onClose={onClose} wide title={machine ?? ''} footer={<button className="btn" onClick={onClose}>{t('Fermer', 'Close')}</button>}>
        <div className="ms-top">
          <section className="card ms-card">
            <h4 className="ms-h">{t('Informations', 'Information')}</h4>
            <dl className="ms-dl">
              <div>
                <dt>{t('Centre de travail', 'Work centre')}</dt>
                <dd>{centre ? <span className="ms-centre"><CentreLogo centre={centre} size={12} />{centre.name}</span> : <span className="faint">{t('Aucun centre', 'No centre')}</span>}</dd>
              </div>
              <div><dt>{t('Opérations', 'Operations')}</dt><dd>{mine.length}{external > 0 && <span className="faint small"> · {external} {t('externe(s)', 'external')}</span>}</dd></div>
              <div><dt>{t('Familles', 'Families')}</dt><dd>{families.length ? families.join(', ') : dash}</dd></div>
              {press && (
                <>
                  <div><dt>{t('Presse (catalogue)', 'Press (catalog)')}</dt><dd>{press.process}</dd></div>
                  <div><dt>{t('Feuille maximale', 'Largest sheet')}</dt><dd>{press.maxWidthIn && press.maxHeightIn ? `${fmtNum(press.maxWidthIn, 2)} × ${fmtNum(press.maxHeightIn, 2)} po` : dash}</dd></div>
                </>
              )}
            </dl>
          </section>
          {photo && <img className="ms-photo" src={photo} alt={machine ?? ''} />}
        </div>

        <section className="card ms-card">
          <h4 className="ms-h">{t('Setup de la machine, par opération', 'Machine set-up, by operation')}</h4>
          {mine.length === 0 ? (
            <p className="faint small">{t('Aucune opération du catalogue n’utilise cette machine. Dans la fiche d’une opération, remplis le champ Machine pour la relier.', 'No catalog operation runs on this machine. Fill the Machine field of an operation sheet to link it.')}</p>
          ) : (
            <div className="table-wrap">
              <table className="table ms-table">
                <thead>
                  <tr>
                    <th>{t('Opération', 'Operation')}</th>
                    <th>{t('Calcul', 'Calculation')}</th>
                    <th className="num">{t('Vitesse', 'Speed')}</th>
                    <th className="num">{t('Employés', 'Staff')}</th>
                    <th className="num">{t('Coûtant', 'Cost')}</th>
                    <th className="num">{t('Vendant', 'Selling')}</th>
                    <th className="num">{t('Marge', 'Margin')}</th>
                    <th className="num">{t('Mise en route', 'Set-up')}</th>
                    <th className="num">{t('Temps min.', 'Min. time')}</th>
                    <th className="num">{t('Temps MET', 'MET time')}</th>
                    <th className="num">{t('Mise en train / lot', 'Make-ready / lot')}</th>
                    <th>{t('Format papier max.', 'Max paper')}</th>
                    <th className="num">{t('Pertes départ / min.', 'Waste start / min.')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {mine.map((o) => {
                    const m = marginOf(o);
                    return (
                      <tr key={o.id} className={manage ? 'ms-row' : undefined} onClick={manage ? () => setEdit(o) : undefined}>
                        <td>
                          <strong>{o.name}</strong>
                          {o.active === false && <span className="badge" style={{ marginLeft: 8 }}>{t('Inactif', 'Inactive')}</span>}
                          <div className="faint small">{o.family}{o.kind === 'external' && ` · ${o.supplier || t('sous-traitance', 'subcontract')}`}</div>
                        </td>
                        <td>
                          {o.calc === 'area' ? t('Au pi²', 'By area') : t('À l’heure', 'By the hour')}
                          <div className="faint small">{o.basis === 'sheets' ? t('feuilles de presse', 'press sheets') : o.basis === 'finished' ? t('produit fini', 'finished product') : t(UNIT_LABEL[o.unit])}</div>
                        </td>
                        <td className="num">{speedOf(o)}</td>
                        <td className="num">{o.crew ?? dash}</td>
                        <td className="num">{o.costRate ? fmtMoney(o.costRate) : dash}</td>
                        <td className="num">{fmtMoney(o.rate)}</td>
                        <td className="num">{m ? <span className={`badge ${m.pct < 0 ? 'badge-err' : m.pct < 20 ? 'badge-warn' : 'badge-ok'}`}>{fmtNum(m.pct, 0)} %</span> : dash}</td>
                        <td className="num">{fmtMoney(o.setup)}</td>
                        <td className="num">{o.minTime || dash}</td>
                        <td className="num">{o.makeReady || dash}</td>
                        <td className="num">{o.makeReadyLot || dash}</td>
                        <td>{size(o.paperMax)}{o.paperMin && <div className="faint small">{t('min.', 'min.')} {size(o.paperMin)}</div>}</td>
                        <td className="num">{o.wasteStart != null || o.wasteMin != null ? `${o.wasteStart ?? dash} / ${o.wasteMin ?? dash}` : dash}</td>
                        <td className="num">{manage && <Pencil size={14} aria-hidden="true" />}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {manage && mine.length > 0 && <p className="faint small">{t('Clique une ligne pour ouvrir la fiche complète de l’opération (tarifs, vitesse, pertes, tirages, matériel relié).', 'Click a row to open the full operation sheet (rates, speed, waste, run tiers, linked materials).')}</p>}
        </section>

        {notes.length > 0 && (
          <section className="card ms-card">
            <h4 className="ms-h">{t('Capacité et limites (notes des fiches)', 'Capacity and limits (sheet notes)')}</h4>
            <div className="ms-notes">
              {notes.map(({ o, text }) => (
                <div key={o.id}>
                  <strong className="small">{o.name}</strong>
                  <pre>{text}</pre>
                </div>
              ))}
            </div>
          </section>
        )}
      </Modal>

      <OperationEditor
        value={edit}
        isNew={!!edit && !ops.some((r) => r.id === edit.id)}
        onChange={setEdit}
        onSave={save}
        onClose={() => setEdit(null)}
        onDelete={async () => {
          if (!edit || !window.confirm(t(`Supprimer « ${edit.name} » ?`, `Delete "${edit.name}"?`))) return;
          await estOperations.remove(edit.id);
          setEdit(null);
        }}
        onDuplicate={() => edit && setEdit({ ...edit, id: uid('op_'), name: `${edit.name} (${t('copie', 'copy')})` })}
      />
    </>
  );
}
