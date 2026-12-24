import { useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { AlertTriangle, Check, CircleDashed, Download, FileSpreadsheet, Minus, Save, Trash2, Upload } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { uid, useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { PageHeader, useToast } from '@/components/ui';
import { buildXlsx, downloadXlsx } from '../../registre/xlsx';
import { upsBatches, upsSetups } from '../stores';
import { MAX_SHIPMENTS, accessLine, NEW_OPTIONS, PACKAGING, SERVICES, batchFiles, boxesOf, columnsOf, fieldOf, findHeader, guess, listTable, serviceFits, setupFor, shipmentsOf, type FieldId, type Fixes, type Mapping, type Options, type Problem, type SavedBatch, type Setup, type Shipment } from '../ups/batch';
import { readTable, type Sheet } from '../ups/xlsxRead';
import { UpsLabel } from '../ups/UpsLabel';

const fileName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'liste';

const whole = (s: string) => Math.max(0, Math.floor(Number(s)) || 0);

function saveText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** From a customer's distribution list to the files UPS imports, and the finished list in Excel. */
export function UpsBatch() {
  const { t, lang, fmtDate } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const { rows: setups } = useCollection(upsSetups);
  const { rows: batches } = useCollection(upsBatches);
  const [file, setFile] = useState<{ name: string; sheets: Sheet[] }>();
  const [tab, setTab] = useState(0);
  const [header, setHeader] = useState(0);
  const [map, setMap] = useState<Mapping>({});
  const [options, setOptions] = useState<Options>(NEW_OPTIONS);
  const [fixes, setFixes] = useState<Fixes>({});
  const [skipped, setSkipped] = useState<number[]>([]);
  const [setupName, setSetupName] = useState('');
  const [over, setOver] = useState(false);
  const [saved, setSaved] = useState<SavedBatch>();
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => file?.sheets[tab]?.rows ?? [], [file, tab]);
  const cols = useMemo(() => columnsOf(rows, header), [rows, header]);
  const all = useMemo(() => shipmentsOf(rows, header, map, options, fixes), [rows, header, map, options, fixes]);
  const list = all.list.filter((s) => !skipped.includes(s.row));
  const blocked = list.some((s) => s.problems.some((p) => p.level === 'error'));
  // What no line has is asked once, in the checklist, not on every line.
  const troubled = list.map((s) => ({ ...s, problems: s.problems.filter((p) => p.code !== 'missing' || map[p.field]?.cols.length) })).filter((s) => s.problems.length);
  const errors = troubled.filter((s) => s.problems.some((p) => p.level === 'error'));
  const warned = troubled.filter((s) => !errors.includes(s));

  /** Anything that changes the list makes the files already made out of date. */
  const edit = (fn: () => void) => { setSaved(undefined); fn(); };
  const useSetup = (s: Setup) => edit(() => { setMap(s.map); setOptions({ ...NEW_OPTIONS, ...s.options, boxMode: (s.options as Partial<Options>).boxMode ?? (s.options.perBox && s.map.qty?.cols.length ? 'qty' : 'fixed') }); setSetupName(s.name); });
  const openTab = (sheets: Sheet[], i: number, at = findHeader(sheets[i].rows)) => {
    setTab(i);
    setHeader(at);
    setFixes({});
    setSkipped([]);
    setSaved(undefined);
    const known = setupFor(setups, columnsOf(sheets[i].rows, at));
    if (known) return useSetup(known);
    setSetupName('');
    setMap(guess(sheets[i].rows, at));
  };
  const open = async (f: File | undefined) => {
    if (!f) return;
    try {
      const sheets = (await readTable(f)).filter((s) => s.rows.some((r) => r.some(Boolean)));
      if (!sheets.length) throw new Error('empty');
      // The tab that looks the most like a list of addresses comes first.
      const score = sheets.map((s) => shipmentsOf(s.rows, findHeader(s.rows), guess(s.rows, findHeader(s.rows)), NEW_OPTIONS).list.length && Object.values(guess(s.rows, findHeader(s.rows))).length);
      setFile({ name: f.name.replace(/\.\w+$/, ''), sheets });
      openTab(sheets, score.indexOf(Math.max(...score)));
    } catch (e) {
      const m = (e as Error).message;
      toast(m === 'old xls' ? t('Ancien format .xls : enregistrez-le en .xlsx dans Excel.', 'Old .xls format: save it as .xlsx in Excel.') : m === 'too large' ? t('Fichier trop gros.', 'File too large.') : m === 'empty' ? t('Ce fichier est vide.', 'This file is empty.') : t('Impossible de lire ce fichier. Il faut un Excel (.xlsx) ou un CSV.', 'This file cannot be read. An Excel (.xlsx) or CSV file is needed.'), 'err');
    }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void open(e.dataTransfer.files[0]);
  };
  const assign = (id: FieldId, col: string, join: boolean) => edit(() => setMap((m) => ({ ...m, [id]: { cols: join ? [...(m[id]?.cols ?? []), col] : [col], fixed: '' } })));
  const remove = (id: FieldId, col: string) => edit(() => setMap((m) => ({ ...m, [id]: { cols: (m[id]?.cols ?? []).filter((c) => c !== col), fixed: '' } })));
  const fixed = (id: FieldId, v: string) => edit(() => setMap((m) => ({ ...m, [id]: { cols: [], fixed: v } })));
  const opt = (p: Partial<Options>) => edit(() => setOptions((o) => ({ ...o, ...p })));

  const inList = (id: FieldId) => !!map[id]?.cols.length;
  const fix = (r: number, id: FieldId, v: string) => edit(() => setFixes((f) => ({ ...f, [r]: { ...f[r], [id]: v } })));
  const byList = options.homes === 'list' && inList('residential');
  const homes = list.filter((s) => s.values.residential === '1').length;
  const byQty = options.boxMode === 'qty';
  const pieces = list.reduce((n, s) => n + (Number(s.values.qty) || 0), 0);
  const doubts = list.filter((s) => s.place);
  const codes = list.flatMap((s) => { const id = accessLine(s.values); return id ? [{ s, id }] : []; });

  const saveSetup = async () => {
    const name = setupName.trim();
    const old = setups.find((s) => s.name.toLowerCase() === name.toLowerCase());
    try {
      if (old) await upsSetups.remove(old.id);
      await upsSetups.insert({ id: old?.id ?? uid('ups_'), name, map, options });
      toast(t(`Modèle « ${name} » enregistré.`, `Setup “${name}” saved.`));
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };
  const finish = async () => {
    setBusy(true);
    const b: SavedBatch = { id: uid('upsb_'), name: `${setupName ? `${setupName} — ` : ''}${file!.sheets.length > 1 ? file!.sheets[tab].name : file!.name}`, at: new Date().toISOString(), by: user?.displayName ?? '', options, list };
    try {
      await upsBatches.insert(b);
      setSaved(b);
    } catch (e) {
      toast((e as Error).message, 'err');
    }
    setBusy(false);
  };

  const has = (id: FieldId) => inList(id) || !!map[id]?.fixed;
  const own = options.packaging === '2';
  const abroad = list.some((s) => s.values.country !== 'CA');
  const dims = (['length', 'width', 'height'] as const).filter((id) => has(id)).length;
  const countries = list.map((s) => s.values.country);
  const serviceOk = serviceFits(options.service, countries);
  const ready = !blocked && (options.boxMode === 'qty' ? options.perBox > 0 : options.boxes > 0) && serviceOk && !!options.account.trim() && !(own && dims > 0 && dims < 3);
  type State = 'list' | 'all' | 'todo' | 'optional';
  const row = (key: string, label: string, state: State, control: ReactNode, note?: string) => (
    <li key={key} className={`is-${state}`}>
      {state === 'todo' ? <AlertTriangle size={17} /> : state === 'optional' ? <CircleDashed size={17} /> : <Check size={17} />}
      <div><b>{label}</b><small>{note ?? (state === 'list' ? t('Dans la liste', 'In the list') : state === 'all' ? t('Pareil pour tous', 'Same for all') : state === 'todo' ? t('Pas dans la liste : à fournir', 'Not in the list: needed') : t('Facultatif', 'Optional'))}</small></div>
      <div className="ub-ctl">{control}</div>
    </li>
  );
  const typed = (id: FieldId, props: { unit?: string; numeric?: boolean; wide?: boolean } = {}) =>
    inList(id) ? <span className="badge badge-ok">{map[id]!.cols.join(' + ')}</span> : (
      <label className="ub-in"><input className="input" style={{ width: props.wide ? 200 : 90 }} inputMode={props.numeric ? 'decimal' : undefined} maxLength={fieldOf(id).max} aria-label={t(fieldOf(id).fr, fieldOf(id).en)} value={map[id]?.fixed ?? ''} onChange={(e) => fixed(id, e.target.value)} />{props.unit}</label>
    );
  const need = (id: FieldId, required: boolean): State => (inList(id) ? 'list' : map[id]?.fixed ? 'all' : required ? 'todo' : 'optional');
  const address = (['address1', 'city', 'province', 'postal'] as const).filter((id) => !has(id));
  const who = has('company') || has('contact');
  const kg = options.units === 'KG';
  const cm = kg ? 'cm' : t('po', 'in');

  return (
    <Page wide>
      <PageHeader eyebrow={t('Expédition', 'Shipping')} title={t('Distribution UPS', 'UPS distribution')} subtitle={t('Déposez la liste du client : Imago prépare le fichier que UPS importe.', 'Drop the customer’s list: Imago prepares the file UPS imports.')} />
      <label className={`ub-drop${over ? ' is-over' : ''}${file ? ' is-small' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
        <input type="file" accept=".xlsx,.xlsm,.csv" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
        {file ? <FileSpreadsheet size={22} /> : <Upload size={34} />}
        <span><b>{file ? file.name : t('Déposez la liste Excel ici', 'Drop the Excel list here')}</b><small>{file ? t('Déposez-en une autre pour recommencer', 'Drop another one to start over') : t('ou cliquez pour la choisir (.xlsx ou .csv)', 'or click to choose it (.xlsx or .csv)')}</small></span>
      </label>

      {file && (
        <>
          <section className="card card-pad ub-step">
            <h3><i>1</i> {t('Associer les colonnes à l’étiquette', 'Match the columns to the label')}</h3>
            <div className="row row-wrap ub-bar">
              {file.sheets.length > 1 && <label className="ub-in">{t('Onglet', 'Tab')} <select className="select" value={tab} onChange={(e) => openTab(file.sheets, Number(e.target.value))}>{file.sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></label>}
              <label className="ub-in">{t('Titres à la ligne', 'Headings on row')} <input className="input" type="number" min={1} max={rows.length} style={{ width: 80 }} value={header + 1} onChange={(e) => { const n = Math.min(rows.length, Math.max(1, Number(e.target.value) || 1)); if (n - 1 !== header) openTab(file.sheets, tab, n - 1); }} /></label>
              {setups.length > 0 && <label className="ub-in">{t('Modèle', 'Setup')} <select className="select" value={setups.find((s) => s.name === setupName)?.id ?? ''} onChange={(e) => { const s = setups.find((x) => x.id === e.target.value); if (s) useSetup(s); }}><option value="">{t('Aucun', 'None')}</option>{setups.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
            </div>
            <UpsLabel rows={rows} header={header} cols={cols} map={map} list={list} options={options} onAssign={assign} onRemove={remove} onEdit={fix} />
          </section>

          <section className="card card-pad ub-step">
            <h3><i>2</i> {t('Ce que la liste dit, et ce qui manque', 'What the list says, and what is missing')}</h3>
            <ul className="ub-check">
              {row('who', t('Destinataire', 'Recipient'), who ? 'list' : 'todo', null, who ? undefined : t('Déposez un nom ou une entreprise sur l’étiquette', 'Drop a name or a company on the label'))}
              {row('address', t('Adresse complète', 'Full address'), address.length ? 'todo' : 'list', null, address.length ? `${t('Manque', 'Missing')} : ${address.map((id) => t(fieldOf(id).fr, fieldOf(id).en)).join(', ')}` : undefined)}
              {row('country', t('Pays', 'Country'), need('country', true), typed('country'))}
              {row('service', t('Service UPS', 'UPS service'), serviceOk ? 'all' : 'todo', <select className="select" aria-label={t('Service UPS', 'UPS service')} value={options.service} onChange={(e) => opt({ service: e.target.value })}><option value="">{t('Choisir…', 'Choose…')}</option>{SERVICES.filter(([c]) => c === options.service || serviceFits(c, countries)).map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}</select>, options.service && !serviceOk ? t('UPS refuse ce service pour ces adresses : choisissez-en un autre', 'UPS refuses this service for these addresses: choose another one') : undefined)}
              {row('packaging', t('Emballage', 'Packaging'), 'all', <select className="select" aria-label={t('Emballage', 'Packaging')} value={options.packaging} onChange={(e) => opt({ packaging: e.target.value })}>{PACKAGING.map(([c, fr, en]) => <option key={c} value={c}>{t(fr, en)}</option>)}</select>)}
              {row('weight', t('Poids d’une boîte', 'Weight of a box'), need('weight', own), <>{typed('weight', { numeric: true })}<select className="select" aria-label={t('Unités', 'Units')} value={options.units} onChange={(e) => opt({ units: e.target.value as Options['units'] })}><option value="KG">kg / cm</option><option value="LB">lb / {t('po', 'in')}</option></select></>)}
              {own && row('dims', t('Dimensions de la boîte', 'Box dimensions'), dims === 3 ? (inList('length') ? 'list' : 'all') : dims ? 'todo' : 'optional', <>{typed('length', { numeric: true })}×{typed('width', { numeric: true })}×{typed('height', { numeric: true, unit: cm })}</>, dims ? undefined : t('Facultatif pour UPS, mais recommandé : UPS facture selon le volume', 'Optional for UPS, but recommended: UPS bills by volume'))}
              {row('qty', t('Nombre de boîtes', 'Number of boxes'), byQty ? (inList('qty') && options.perBox ? 'list' : 'todo') : options.boxes ? 'all' : 'todo', <span className="ub-opts">
                <span className="ub-in"><label><input type="radio" name="ub-boxes" checked={!byQty} onChange={() => opt({ boxMode: 'fixed' })} /> {t('Nombre fixe', 'Fixed number')}</label>
                  {!byQty && <label className="ub-in"><input className="input" style={{ width: 80 }} inputMode="numeric" aria-label={t('Boîtes par destinataire', 'Boxes per recipient')} value={options.boxes || ''} onChange={(e) => opt({ boxes: Math.min(250, whole(e.target.value)) })} /> {t('par destinataire', 'per recipient')}</label>}</span>
                <span className="ub-in"><label><input type="radio" name="ub-boxes" checked={byQty} onChange={() => opt({ boxMode: 'qty' })} /> {t('Selon la quantité', 'From the quantity')}</label>
                  {byQty && <><select className="select" aria-label={t('Colonne de la quantité', 'Quantity column')} value={map.qty?.cols[0] ?? ''} onChange={(e) => (e.target.value ? assign('qty', e.target.value, false) : fixed('qty', ''))}><option value="">{t('Choisir la colonne…', 'Choose the column…')}</option>{cols.map((c) => <option key={c.key}>{c.key}</option>)}</select>
                    <label className="ub-in">÷ <input className="input" style={{ width: 80 }} inputMode="numeric" value={options.perBox || ''} onChange={(e) => opt({ perBox: whole(e.target.value) })} /> {t('par boîte', 'per box')}</label></>}</span>
              </span>, !byQty ? (options.boxes ? t(`${boxesOf(list)} boîtes en tout`, `${boxesOf(list)} boxes in all`) : t('Entrez le nombre de boîtes', 'Enter the number of boxes')) : !inList('qty') ? t('Choisissez la colonne de la quantité', 'Choose the quantity column') : !options.perBox ? t('Entrez combien de pièces entrent dans une boîte', 'Enter how many pieces fit in a box') : t(`${pieces} pièces ÷ ${options.perBox} = ${boxesOf(list)} boîtes, arrondi au haut pour chaque destinataire`, `${pieces} pieces ÷ ${options.perBox} = ${boxesOf(list)} boxes, rounded up for each recipient`))}
              {row('ref1', t('Référence 1 (no de docket, magasin…)', 'Reference 1 (docket no., store…)'), need('ref1', false), typed('ref1', { wide: true }))}
              {row('ref2', t('Référence 2', 'Reference 2'), need('ref2', false), typed('ref2', { wide: true }))}
              {(abroad || has('goods')) && row('goods', t('Description du contenu', 'Description of goods'), need('goods', abroad), typed('goods', { wide: true }))}
              {row('homes', t('Résidence ou commerce', 'Home or business'), byList ? 'list' : 'all', <select className="select" aria-label={t('Résidence ou commerce', 'Home or business')} value={byList ? `col:${map.residential!.cols[0]}` : options.homes === 'list' ? 'auto' : options.homes} onChange={(e) => { const v = e.target.value; if (v.startsWith('col:')) assign('residential', v.slice(4), false); opt({ homes: v.startsWith('col:') ? 'list' : (v as Options['homes']) }); }}>
                <option value="auto">{t('Détecter selon l’adresse', 'Detect from the address')}</option><option value="yes">{t('Toutes des résidences', 'All homes')}</option><option value="no">{t('Tous des commerces', 'All businesses')}</option>
                <optgroup label={t('Selon une colonne de la liste', 'From a column of the list')}>{cols.map((c) => <option key={c.key} value={`col:${c.key}`}>{c.key}</option>)}</optgroup>
              </select>, `${t(`${homes} résidences, ${list.length - homes} commerces`, `${homes} homes, ${list.length - homes} businesses`)}${doubts.length ? t(` · ${doubts.length} à confirmer plus bas`, ` · ${doubts.length} to confirm below`) : ''}`)}
              {row('more', t('Options', 'Options'), 'optional', <span className="ub-opts">
                <label><input type="checkbox" checked={options.signature === 'S'} onChange={(e) => opt({ signature: e.target.checked ? 'S' : '' })} /> {t('Signature requise', 'Signature required')}</label>
                <label><input type="checkbox" checked={options.notify} onChange={(e) => opt({ notify: e.target.checked })} /> {t('UPS avise le destinataire par courriel', 'UPS emails the recipient')}</label>
              </span>)}
              {row('account', t('Compte UPS à facturer', 'UPS account to bill'), options.account.trim() ? 'all' : 'todo', <input className="input" style={{ width: 200 }} maxLength={40} value={options.account} placeholder={t('Nom du compte', 'Account name')} aria-label={t('Compte UPS à facturer', 'UPS account to bill')} onChange={(e) => opt({ account: e.target.value })} />, t('Un rappel : UPS le demande sur son site, le fichier ne le contient pas', 'A reminder: UPS asks for it on its site, the file does not hold it'))}
            </ul>
            <div className="row row-wrap ub-bar">
              <label className="ub-in">{t('Enregistrer ces choix sous', 'Save these choices as')} <input className="input" value={setupName} maxLength={40} placeholder={t('ex. : UPS + nom du client', 'e.g. UPS + customer name')} onChange={(e) => setSetupName(e.target.value)} /></label>
              <button type="button" className="btn" disabled={!setupName.trim()} onClick={saveSetup}><Save size={16} /> {t('Enregistrer le modèle', 'Save the setup')}</button>
              <span className="small muted">{t('La prochaine liste avec les mêmes titres se remplira toute seule.', 'The next list with the same headings fills in by itself.')}</span>
            </div>
          </section>

          <section className="card card-pad ub-step">
            <h3><i>3</i> {t('Vérifier', 'Check')}</h3>
            <div className="ub-sum">
              <span className="badge badge-ok">{t(`${list.length} destinataires · ${boxesOf(list)} boîtes`, `${list.length} recipients · ${boxesOf(list)} boxes`)}</span>
              {errors.length > 0 && <span className="badge badge-err">{t(`${errors.length} à corriger`, `${errors.length} to fix`)}</span>}
              {warned.length > 0 && <span className="badge badge-warn">{t(`${warned.length} à regarder`, `${warned.length} to look at`)}</span>}
              {skipped.length > 0 && <span className="badge">{t(`${skipped.length} retirés`, `${skipped.length} removed`)} <button type="button" className="ub-undo" onClick={() => edit(() => setSkipped([]))}>{t('Remettre', 'Put back')}</button></span>}
            </div>
            {all.ignored.length > 0 && <p className="small muted">{t('Lignes sans adresse, laissées de côté', 'Rows without an address, set aside')} : {all.ignored.slice(0, 8).map((x) => `${x.row} (${x.text})`).join(' ; ')}{all.ignored.length > 8 && ` … +${all.ignored.length - 8}`}</p>}
            <ProblemList list={[...errors, ...warned]} onFix={fix} onSkip={(r) => edit(() => setSkipped((s) => [...s, r]))} />
            {doubts.length > 0 && (
              <details className="ub-codes" open>
                <summary>{t(`Résidence ou commerce ? (${doubts.length} à confirmer)`, `Home or business? (${doubts.length} to confirm)`)}</summary>
                <p className="small muted">{byList ? t('La liste dit une chose, l’adresse en suggère une autre. Sans réponse, la liste l’emporte.', 'The list says one thing, the address suggests another. Without an answer, the list wins.') : t('Rien ne permet de trancher. Sans réponse, UPS reçoit « commerce ».', 'Nothing settles it. Without an answer, UPS receives “business”.')}{byList && <> <button type="button" className="ub-undo" onClick={() => opt({ homes: 'auto' })}>{t('Suivre plutôt l’adresse pour tous', 'Follow the address for all instead')}</button></>}</p>
                <div className="ub-fix">{doubts.slice(0, 80).map((s) => (
                  <div key={s.row}>
                    <div><b>{s.values.contact || s.values.company}</b><small>{t('Ligne', 'Row')} {s.row}</small></div>
                    <span className="small">{[s.values.address1, s.values.address2, s.values.address3].filter(Boolean).join(', ')}</span>
                    <span className="row" style={{ gap: 6 }}>{(['1', '0'] as const).map((v) => <button key={v} type="button" className={`btn btn-sm${s.place === (v === '1' ? 'home' : 'business') ? ' btn-primary' : ''}`} onClick={() => fix(s.row, 'residential', v)}>{v === '1' ? t('Résidence', 'Home') : t('Commerce', 'Business')}</button>)}</span>
                  </div>
                ))}</div>
              </details>
            )}
            {codes.length > 0 && (
              <details className="ub-codes" open>
                <summary>{t(`Codes d’accès imprimés sur l’étiquette (${codes.length})`, `Entry codes printed on the label (${codes.length})`)}</summary>
                <div className="ub-fix">{codes.map(({ s, id }) => (
                  <div key={s.row}>
                    <div><b>{s.values.contact || s.values.company}</b><small>{t('Ligne', 'Row')} {s.row} · {s.values.city}</small></div>
                    <label className="field"><span>{t(fieldOf(id).fr, fieldOf(id).en)}</span><FixInput value={s.values[id]} max={fieldOf(id).max} onSave={(v) => fix(s.row, id, v)} /></label>
                  </div>
                ))}</div>
              </details>
            )}
          </section>

          <section className="card card-pad ub-step">
            <h3><i>4</i> {t('Fichiers', 'Files')}</h3>
            {saved ? <Files b={saved} lang={lang} /> : (
              <>
                <button type="button" className="btn btn-primary" disabled={busy || !list.length || !ready} onClick={finish}><Check size={16} /> {t('Préparer les fichiers', 'Prepare the files')}</button>
                {!ready && <p className="small muted">{t('Complétez d’abord ce qui est marqué en orange et en rouge.', 'First complete what is marked in orange and red.')}</p>}
              </>
            )}
            {saved && <ol className="ub-how">
              <li>{t('Sur ups.com, ouvrez l’expédition par lots (Batch File Shipping) et choisissez le fichier CSV.', 'On ups.com, open Batch File Shipping and choose the CSV file.')}</li>
              <li>{t('Vérifiez l’adresse d’expédition, puis choisissez le compte', 'Check the ship-from address, then choose the account')} <b>{saved.options.account}</b>.</li>
              <li>{t('Utilisez l’aperçu (Preview Batch) avant d’imprimer : UPS y montre le service et les erreurs.', 'Use Preview Batch before printing: UPS shows the service and any error there.')}</li>
            </ol>}
          </section>
        </>
      )}

      {batches.length > 0 && (
        <section className="card card-pad ub-step">
          <h3>{t('Listes déjà préparées', 'Lists already prepared')}</h3>
          <p className="small muted">{t('Imago garde les adresses pour refaire les fichiers. Supprimez une liste quand elle ne sert plus.', 'Imago keeps the addresses so the files can be made again. Delete a list once it is no longer needed.')}</p>
          {[...batches].sort((a, b) => b.at.localeCompare(a.at)).map((b) => (
            <div key={b.id} className="ub-old">
              <div><b>{b.name}</b><small>{fmtDate(b.at, true)} · {b.by} · {t(`${boxesOf(b.list)} boîtes`, `${boxesOf(b.list)} boxes`)} · {b.options.account}</small></div>
              <Files b={b} lang={lang} />
              <button type="button" className="btn btn-icon btn-sm" aria-label={t(`Supprimer ${b.name}`, `Delete ${b.name}`)} onClick={() => { if (window.confirm(t(`Supprimer « ${b.name} » ? Cette liste ne pourra plus être téléchargée.`, `Delete “${b.name}”? This list can no longer be downloaded.`))) void upsBatches.remove(b.id); }}><Trash2 size={15} /></button>
            </div>
          ))}
        </section>
      )}
    </Page>
  );
}

function Files({ b, lang }: { b: SavedBatch; lang: 'fr' | 'en' }) {
  const { t } = useI18n();
  const parts = Math.ceil(boxesOf(b.list) / MAX_SHIPMENTS);
  const base = `UPS_${fileName(b.name)}_${b.at.slice(0, 10)}`;
  return (
    <div className="row row-wrap" style={{ gap: 8 }}>
      {Array.from({ length: parts }, (_, i) => <button key={i} type="button" className="btn btn-sm" onClick={() => saveText(`${base}${parts > 1 ? `_${i + 1}` : ''}.csv`, batchFiles(b.list, b.options)[i])}><Download size={15} /> {t('Fichier UPS (CSV)', 'UPS file (CSV)')}{parts > 1 && ` ${i + 1}/${parts}`}</button>)}
      <button type="button" className="btn btn-sm" onClick={() => { const x = listTable(b.list, b.options, lang); downloadXlsx(`${base}.xlsx`, buildXlsx('Distribution', x.columns, x.rows)); }}><FileSpreadsheet size={15} /> {t('Liste (Excel)', 'List (Excel)')}</button>
    </div>
  );
}

function ProblemList({ list, onFix, onSkip }: { list: Shipment[]; onFix: (row: number, id: FieldId, v: string) => void; onSkip: (row: number) => void }) {
  const { t } = useI18n();
  const say = (p: Problem) =>
    p.code === 'missing' ? t('manque', 'missing')
      : p.code === 'long' ? t(`${p.over} caractère(s) de trop`, `${p.over} character(s) too long`)
        : p.code === 'province' ? p.field === 'province' ? t('ne va pas avec le code postal', 'does not go with the postal code') : t('ne va pas avec la province', 'does not go with the province')
          : p.code === 'handling' ? t('lourd : UPS ajoute des frais de manutention', 'heavy: UPS adds a handling charge')
            : t('forme incorrecte', 'wrong format');
  if (!list.length) return <p className="small ub-good"><Check size={16} /> {t('Rien à corriger.', 'Nothing to fix.')}</p>;
  return (
    <div className="ub-fix">
      {list.slice(0, 60).map((s) => (
        <div key={s.row}>
          <div><b>{s.values.company || s.values.contact || '—'}</b><small>{t('Ligne', 'Row')} {s.row} · {[s.values.city, s.values.province].filter(Boolean).join(' ')}</small></div>
          <div className="ub-fields">
            {s.problems.map((p) => {
              const f = fieldOf(p.field);
              return <label key={p.field + p.code} className={`field is-${p.level}`}><span>{t(f.fr, f.en)} : {say(p)}</span><FixInput value={s.values[p.field]} onSave={(v) => onFix(s.row, p.field, v)} /></label>;
            })}
          </div>
          <button type="button" className="btn btn-sm" onClick={() => onSkip(s.row)}><Minus size={14} /> {t('Retirer', 'Remove')}</button>
        </div>
      ))}
      {list.length > 60 && <p className="small muted">{t(`Et ${list.length - 60} autres.`, `And ${list.length - 60} more.`)}</p>}
    </div>
  );
}

/** Saved when leaving the box or on Enter, so the line does not leave the list while it is being typed. */
function FixInput({ value, max, onSave }: { value: string; max?: number; onSave: (v: string) => void }) {
  return <input key={value} maxLength={max} className="input input-sm" defaultValue={value} onBlur={(e) => { if (e.target.value !== value) onSave(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter' && e.currentTarget.value !== value) onSave(e.currentTarget.value); }} />;
}
