import { useEffect, useState, type ReactNode } from 'react';
import { CheckCircle2, Copy, Download, ExternalLink, PenLine } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { API_MODE, api, useCollection } from '@/data/db';
import { logAudit } from '@/data/stores';
import { useI18n } from '@/i18n';
import { Empty, useToast } from '@/components/ui';
import type { O365Tenant } from '../types';
import { ErrorBox, useTenantData } from '../ui';
import { sigRules, sigSettings, sigTemplates } from './stores';
import type { SigSettings } from './types';

export const GUIDE_URL = '/docs/guide-signatures.html';

interface AddinInfo {
  appUrl: string;
  manifestUrl: string;
  clientId: string;
  appIdUri: string;
  scopeUri: string;
  issues: string[];
}

/** Microsoft's own Office applications that must be allowed to ask for a token for the add-in. */
const OFFICE_CLIENTS = [
  'd3590ed6-52b3-4102-aeff-aad2292ab01c',
  'ea5a67f6-b6f3-4338-b240-c655ddc3cc8e',
  '0ec893e0-5785-4de6-99da-4ed124e5296c',
  'bc59ab01-8403-45c6-8796-ac3ef710b3e3',
  '57fb890c-0dab-4253-a5e0-7188c88b2bb4',
  '08e18876-6177-487e-b8b5-cf950c1e598c',
  '4765445b-32c6-49b0-83e6-1d93765276ca',
  '4345a7b9-9a63-4910-a426-35363201d503',
  '27922004-5251-4030-b22d-91ecd9a37ea4',
];

type StepState = 'done' | 'todo';

/** Steps Imago cannot check itself are ticked by hand and remembered in this browser. */
function useChecks(tenantId: string) {
  const key = `imago:sig:steps:${tenantId}`;
  const [done, setDone] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '{}');
    } catch {
      return {};
    }
  });
  useEffect(() => {
    try {
      setDone(JSON.parse(localStorage.getItem(key) ?? '{}'));
    } catch {
      setDone({});
    }
  }, [key]);
  const toggle = (id: string) =>
    setDone((d) => {
      const next = { ...d, [id]: !d[id] };
      localStorage.setItem(key, JSON.stringify(next));
      return next;
    });
  return { done, toggle };
}

function Step({
  n,
  title,
  state,
  auto,
  onToggle,
  children,
}: {
  n: number;
  title: string;
  state: StepState;
  /** True when Imago ticks this step itself. */
  auto?: boolean;
  onToggle?: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className={`card card-pad sig-step ${state === 'done' ? 'is-done' : ''}`}>
      <div className="row">
        <span className="sig-step-n">{state === 'done' ? <CheckCircle2 size={18} /> : n}</span>
        <strong className="spacer">{title}</strong>
        {auto ? (
          <span className={`badge ${state === 'done' ? 'badge-ok' : 'badge-warn'}`}>{state === 'done' ? t('Vérifié automatiquement', 'Checked automatically') : t('À faire', 'To do')}</span>
        ) : (
          <label className="row small">
            <input type="checkbox" checked={state === 'done'} onChange={onToggle} /> {t('C’est fait', 'Done')}
          </label>
        )}
      </div>
      <div className="stack sig-step-body">{children}</div>
    </div>
  );
}

const Code = ({ children, onCopy }: { children: string; onCopy?: (s: string) => void }) => (
  <span className="sig-codecopy">
    <code className="mono small">{children}</code>
    {onCopy && (
      <button className="btn btn-ghost btn-icon btn-sm" title="Copy" onClick={() => onCopy(children)}>
        <Copy size={13} />
      </button>
    )}
  </span>
);

export function DeployTab({ tenant, go }: { tenant: O365Tenant; go: (tab: 'templates' | 'rules') => void }) {
  const { t } = useI18n();
  const { user: me } = useAuth();
  const toast = useToast();
  const info = useTenantData<AddinInfo | null>(API_MODE ? tenant.id : undefined, () => api<AddinInfo>('/o365/signatures/addin'));
  const { rows: templates } = useCollection(sigTemplates);
  const { rows: rules } = useCollection(sigRules);
  const { rows: settingsRows } = useCollection(sigSettings);
  const settings = settingsRows.find((s) => s.id === tenant.id);
  const { done, toggle } = useChecks(tenant.id);
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast(t('Copié', 'Copied')));

  const toggleUnauth = async (on: boolean) => {
    const row: SigSettings = { id: tenant.id, allowUnauthenticated: on };
    if (settings) await sigSettings.update(tenant.id, row);
    else await sigSettings.insert(row);
    await logAudit(me!.id, 'o365.signature.settings', `${tenant.name}: allowUnauthenticated=${on}`);
  };

  if (!API_MODE)
    return (
      <div className="card">
        <Empty icon={<PenLine size={36} />} title={t('Déploiement indisponible dans la démo', 'Deployment is not available in the demo')}>
          <span className="muted">{t('Le complément Outlook est hébergé par le serveur Imago.', 'The Outlook add-in is hosted by the Imago server.')}</span>
        </Empty>
      </div>
    );

  const d = info.data;
  const myTemplates = templates.filter((x) => x.tenant === tenant.id);
  const myRules = rules.filter((x) => x.tenant === tenant.id && x.enabled);
  const state = (ok: boolean): StepState => (ok ? 'done' : 'todo');
  const manual = (id: string): StepState => state(!!done[id]);
  const consentUrl = d?.clientId ? `https://login.microsoftonline.com/${encodeURIComponent(tenant.tenantId)}/adminconsent?client_id=${encodeURIComponent(d.clientId)}` : '';
  const finished = [d && !d.issues.length, done.entra, done.consent, myTemplates.length > 0, myRules.length > 0, done.install, done.verify].filter(Boolean).length;

  return (
    <div className="stack">
      {info.error && <ErrorBox message={info.error} onRetry={info.reload} />}

      <div className="card card-pad stack">
        <div className="row row-wrap">
          <strong className="spacer">{t('Assistant de configuration', 'Setup assistant')}</strong>
          <span className="badge">{finished} / 7</span>
          <a className="btn btn-sm" href={GUIDE_URL} target="_blank" rel="noreferrer">
            <ExternalLink size={14} /> {t('Guide d’utilisation', 'User guide')}
          </a>
        </div>
        <div className="sig-progress">
          <div style={{ width: `${(finished / 7) * 100}%` }} />
        </div>
        <div className="small muted">
          {t('Suivez les 7 étapes dans l’ordre. Les étapes 1, 4 et 5 se cochent toutes seules; pour les autres, cochez « C’est fait » quand c’est terminé.', 'Follow the 7 steps in order. Steps 1, 4 and 5 tick themselves; for the others, tick “Done” when finished.')}
        </div>
      </div>

      <Step n={1} title={t('Adresse publique du portail', 'Public address of the portal')} state={state(!!d && !d.issues.length)} auto>
        {d?.issues.length ? (
          <>
            {d.issues.map((x) => (
              <div key={x} className="badge badge-err" style={{ whiteSpace: 'normal' }}>{x}</div>
            ))}
            <div className="small">
              {t('Sur le serveur, ouvrez le fichier ', 'On the server, open the file ')}
              <Code>.env</Code>
              {t(' et renseignez ', ' and set ')}
              <Code>APP_URL=https://votre-portail.exemple.ca</Code>
              {t(' (adresse https publique, sans « / » à la fin), puis redémarrez Imago.', ' (public https address, no trailing “/”), then restart Imago.')}
            </div>
          </>
        ) : (
          <div className="small">
            {t('Tout est en place : le portail est joignable en https depuis Internet et l’application Microsoft est configurée. Adresse utilisée : ', 'All set: the portal is reachable over https and the Microsoft app is configured. Address used: ')}
            <Code>{d?.appUrl ?? ''}</Code>
          </div>
        )}
        <div className="faint small">{t('Outlook (surtout sur téléphone) refuse un complément qui n’est pas servi en https par un serveur joignable depuis Internet.', 'Outlook (especially on phones) refuses an add-in that is not served over https by a server reachable from the Internet.')}</div>
      </Step>

      <Step n={2} title={t('Connexion unique (SSO) — dans Microsoft Entra', 'Single sign-on (SSO) — in Microsoft Entra')} state={manual('entra')} onToggle={() => toggle('entra')}>
        <div className="small">
          {t('Ouvrez ', 'Open ')}
          <a href="https://entra.microsoft.com" target="_blank" rel="noreferrer">entra.microsoft.com</a>
          {t(' → Applications → Inscriptions d’applications → l’application dont l’ID est ', ' → Applications → App registrations → the app whose ID is ')}
          {d && <Code onCopy={copy}>{d.clientId}</Code>}
          {t('. Puis :', '. Then:')}
        </div>
        {d && (
          <ol className="sig-steps">
            <li>
              <strong>{t('Exposer une API', 'Expose an API')}</strong> → {t('« URI d’ID d’application » → Définir : ', '“Application ID URI” → Set: ')}
              <Code onCopy={copy}>{d.appIdUri}</Code>
            </li>
            <li>
              {t('Même page → « Ajouter une étendue » : nom ', 'Same page → “Add a scope”: name ')}
              <Code onCopy={copy}>access_as_user</Code>
              {t(', qui peut consentir : « Administrateurs et utilisateurs », puis enregistrer.', ', who can consent: “Admins and users”, then save.')}
            </li>
            <li>
              {t('Même page → « Ajouter une application cliente » : ajoutez chacun de ces ID (cochez l’étendue ', 'Same page → “Add a client application”: add each of these IDs (tick the scope ')}
              <Code>access_as_user</Code>
              {t(') :', '):')}
              <div className="sig-ids">
                {OFFICE_CLIENTS.map((c) => (
                  <Code key={c} onCopy={copy}>
                    {c}
                  </Code>
                ))}
              </div>
            </li>
            <li>
              <strong>{t('Manifeste', 'Manifest')}</strong> → {t('trouvez ', 'find ')}
              <Code>accessTokenAcceptedVersion</Code>
              {t(' et mettez ', ' and set it to ')}
              <Code>2</Code>
              {t(', puis enregistrer.', ', then save.')}
            </li>
          </ol>
        )}
      </Step>

      <Step n={3} title={t('Autorisations Microsoft Graph et consentement administrateur', 'Microsoft Graph permissions and admin consent')} state={manual('consent')} onToggle={() => toggle('consent')}>
        <ol className="sig-steps">
          <li>
            {t('Dans la même application : ', 'In the same app: ')}
            <strong>{t('Autorisations d’API → Ajouter une autorisation → Microsoft Graph → Autorisations de l’application', 'API permissions → Add a permission → Microsoft Graph → Application permissions')}</strong>
            {t(', ajoutez : ', ', add: ')}
            <Code>User.Read.All</Code> <Code>GroupMember.Read.All</Code> <Code>Group.Read.All</Code>
          </li>
          <li>
            {t('Le consentement se donne dans ', 'Consent is given in ')}
            <strong>{t('chaque locataire Microsoft 365', 'each Microsoft 365 tenant')}</strong>
            {t(' par un administrateur général. Pour « ', ' by a Global Administrator. For “')}
            {tenant.name}
            {t(' », ouvrez ce lien en tant qu’administrateur et acceptez :', '”, open this link as administrator and accept:')}
            <div className="row row-wrap" style={{ marginTop: 6 }}>
              {consentUrl ? (
                <>
                  <a className="btn btn-sm" href={consentUrl} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} /> {t('Donner le consentement', 'Give consent')}
                  </a>
                  <button className="btn btn-sm" onClick={() => copy(consentUrl)}>
                    <Copy size={14} /> {t('Copier le lien', 'Copy link')}
                  </button>
                </>
              ) : (
                <span className="faint small">…</span>
              )}
            </div>
          </li>
        </ol>
        <div className="faint small">{t('Si vous voyez déjà vos utilisateurs dans l’onglet « Utilisateurs » du module, le consentement de base existe déjà; ce lien ajoute simplement les nouvelles autorisations.', 'If you already see your users on the module’s “Users” tab, base consent exists; this link just adds the new permissions.')}</div>
      </Step>

      <Step n={4} title={t('Créer au moins un modèle de signature', 'Create at least one signature template')} state={state(myTemplates.length > 0)} auto>
        <div className="small">{myTemplates.length ? t(`${myTemplates.length} modèle(s) créé(s).`, `${myTemplates.length} template(s) created.`) : t('Aucun modèle pour l’instant.', 'No template yet.')}</div>
        <div>
          <button className="btn btn-sm" onClick={() => go('templates')}>
            {t('Aller aux modèles', 'Go to templates')}
          </button>
        </div>
      </Step>

      <Step n={5} title={t('Affecter les signatures (qui reçoit quoi)', 'Assign the signatures (who gets what)')} state={state(myRules.length > 0)} auto>
        <div className="small">{myRules.length ? t(`${myRules.length} règle(s) active(s).`, `${myRules.length} active rule(s).`) : t('Aucune règle active : personne ne recevra de signature.', 'No active rule: nobody will get a signature.')}</div>
        <div>
          <button className="btn btn-sm" onClick={() => go('rules')}>
            {t('Aller aux affectations', 'Go to assignments')}
          </button>
        </div>
      </Step>

      <Step n={6} title={t('Installer le complément pour tout le monde (centre d’administration Microsoft 365)', 'Install the add-in for everyone (Microsoft 365 admin center)')} state={manual('install')} onToggle={() => toggle('install')}>
        {d && !d.issues.length ? (
          <>
            <div className="row row-wrap">
              <Code onCopy={copy}>{d.manifestUrl}</Code>
              <a className="btn btn-sm" href={d.manifestUrl} download="imago-signatures-manifest.xml">
                <Download size={14} /> {t('Télécharger le fichier', 'Download the file')}
              </a>
            </div>
            <ol className="sig-steps">
              <li>
                {t('Ouvrez ', 'Open ')}
                <a href="https://admin.microsoft.com/Adminportal/Home#/Settings/IntegratedApps" target="_blank" rel="noreferrer">
                  admin.microsoft.com → {t('Paramètres → Applications intégrées', 'Settings → Integrated apps')}
                </a>
                .
              </li>
              <li>
                {t('Cliquez ', 'Click ')}
                <strong>{t('Téléverser des applications personnalisées', 'Upload custom apps')}</strong>
                {t(' → type d’application « Complément Office » → « Fournir un lien vers le fichier manifeste » : collez l’adresse ci-dessus (ou téléversez le fichier téléchargé).', ' → app type “Office Add-in” → “Provide link to manifest file”: paste the address above (or upload the downloaded file).')}
              </li>
              <li>
                {t('À la question « Qui doit avoir accès ? », choisissez ', 'When asked “Who has access?”, choose ')}
                <strong>{t('Tout le monde', 'Everyone')}</strong>
                {t(' (ou des utilisateurs / groupes précis). Cela n’influence pas quelle signature chacun reçoit : c’est l’onglet Affectations qui décide.', ' (or specific users / groups). This does not change which signature each person gets: the Assignments tab decides.')}
              </li>
              <li>{t('Acceptez les autorisations demandées (lire et écrire le message ouvert), puis « Déployer ».', 'Accept the permissions asked (read and write the open message), then “Deploy”.')}</li>
              <li>{t('Patientez : la mise à disposition prend de quelques minutes à 24 heures. Outlook sur téléphone peut demander de fermer puis rouvrir l’application.', 'Be patient: it takes a few minutes up to 24 hours. Outlook on phones may need the app closed and reopened.')}</li>
            </ol>
          </>
        ) : (
          <div className="faint small">{t('Terminez d’abord l’étape 1.', 'Finish step 1 first.')}</div>
        )}
      </Step>

      <Step n={7} title={t('Vérifier, puis préparer les utilisateurs', 'Check, then prepare the users')} state={manual('verify')} onToggle={() => toggle('verify')}>
        <ol className="sig-steps">
          <li>{t('Avec un compte de test (idéalement visé par une règle précise), ouvrez Outlook sur le Web (outlook.office.com) et écrivez un nouveau message : la signature doit apparaître en quelques secondes. Essayez aussi une réponse.', 'With a test account (ideally covered by a specific rule), open Outlook on the web (outlook.office.com) and write a new message: the signature should appear within seconds. Try a reply too.')}</li>
          <li>{t('Répétez dans Outlook de bureau (Windows ou Mac) puis dans l’application Outlook du téléphone (version 4.2352.0 ou plus récente).', 'Repeat in desktop Outlook (Windows or Mac), then in the Outlook phone app (version 4.2352.0 or later).')}</li>
          <li>
            <strong>{t('Demandez à chacun de retirer sa propre signature Outlook', 'Ask everyone to remove their own Outlook signature')}</strong>
            {t(' (Web : Paramètres → Courrier → Rédiger et répondre; Bureau : Fichier → Options → Courrier → Signatures; Téléphone : Paramètres → Signature). Sinon, deux signatures s’afficheront.', ' (Web: Settings → Mail → Compose and reply; Desktop: File → Options → Mail → Signatures; Phone: Settings → Signature). Otherwise two signatures will show.')}
          </li>
          <li>{t('Partagez le guide aux utilisateurs :', 'Share the user guide:')} <a href={GUIDE_URL} target="_blank" rel="noreferrer">{window.location.origin + GUIDE_URL}</a></li>
        </ol>
        <div className="badge badge-warn" style={{ whiteSpace: 'normal' }}>
          {t(
            'Téléphone : seule l’application Outlook est couverte. Les applications courrier intégrées (Mail d’iPhone, Samsung Mail, Gmail) n’exécutent pas de compléments et n’auront pas la signature. Sur téléphone, la connexion unique (SSO) n’est pas garantie : si la signature n’apparaît pas sur mobile mais fonctionne sur le Web, activez le mode simplifié ci-dessous.',
            'Phones: only the Outlook app is covered. Built-in mail apps (iPhone Mail, Samsung Mail, Gmail) do not run add-ins and will not get the signature. Single sign-on is not guaranteed on phones: if the signature shows on the web but not on mobile, turn on the simplified mode below.',
          )}
        </div>
      </Step>

      <div className="card card-pad stack">
        <strong>{t('Mode simplifié (sans SSO)', 'Simplified mode (no SSO)')}</strong>
        <label className="row">
          <input type="checkbox" checked={!!settings?.allowUnauthenticated} onChange={(e) => toggleUnauth(e.target.checked)} />
          {t('Accepter les demandes qui ne portent que l’adresse courriel de la personne', 'Accept requests that only carry the person’s e-mail address')}
        </label>
        <div className="small muted">
          {t(
            'Utile pour essayer avant de configurer le SSO, ou si le SSO n’est pas disponible sur certains téléphones. Moins sûr : quiconque connaît une adresse de ce locataire peut obtenir la signature (nom, titre, téléphones) de cette personne. Désactivez-le si le SSO fonctionne partout.',
            'Handy to try things before SSO is set up, or if SSO is unavailable on some phones. Less safe: anyone who knows an address in this tenant can get that person’s signature (name, title, phone numbers). Turn it off if SSO works everywhere.',
          )}
        </div>
      </div>
    </div>
  );
}
