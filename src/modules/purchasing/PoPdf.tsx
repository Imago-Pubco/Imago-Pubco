import { useMemo, useRef, useState } from 'react';
import { Mail, Printer } from 'lucide-react';
import { useCollection } from '@/data/db';
import { useI18n } from '@/i18n';
import { Modal } from '@/components/ui';
import pubcoLogo from '@/branding/pubco-logo-black.png';
import pubcoLogoWhite from '@/branding/pubco-logo-white.png';
import pubcoIcon from '@/branding/pubco-icon-white.png';
import { supplierProfiles, type PurchaseOrder } from './store';
import { supplierKey } from './procurement';
import { poPdfHtml, type PoPdfTemplate } from './poDocument';
import './procurement.css';

const KEY = 'imago:poPdfTemplate';
const LOOKS: { id: PoPdfTemplate; fr: string; en: string; hint: { fr: string; en: string } }[] = [
  { id: 'v1', fr: 'V1 Classique', en: 'V1 Classic', hint: { fr: 'Comme le PDF de Business Central', en: 'Like the Business Central PDF' } },
  { id: 'v2', fr: 'V2 Atelier', en: 'V2 Atelier', hint: { fr: 'Pleine page, moderne', en: 'Full page, modern' } },
];

/** The purchase order as a document for the supplier: pick a look, print or save it as a PDF, or send it by e-mail. */
export function PoPdf({ po, onClose }: { po: PurchaseOrder; onClose: () => void }) {
  const { t } = useI18n();
  const { rows: profiles } = useCollection(supplierProfiles);
  const prof = profiles.find((p) => supplierKey(p.name) === supplierKey(po.supplier));
  const [look, setLook] = useState<PoPdfTemplate>(() => (localStorage.getItem(KEY) === 'v2' ? 'v2' : 'v1'));
  const frame = useRef<HTMLIFrameElement>(null);
  const [h, setH] = useState(1056);
  const assets = useMemo(() => ({
    logoUrl: new URL(pubcoLogo, window.location.origin).href,
    logoWhiteUrl: new URL(pubcoLogoWhite, window.location.origin).href,
    iconUrl: new URL(pubcoIcon, window.location.origin).href,
  }), []);
  const html = useMemo(() => poPdfHtml(po, look, assets, prof), [po, look, assets, prof]);
  const pick = (l: PoPdfTemplate) => { setLook(l); localStorage.setItem(KEY, l); };
  const fit = () => {
    const doc = frame.current?.contentDocument;
    const page = doc?.querySelector('.page') as HTMLElement | null;
    if (page) setH(Math.max(1056, Math.ceil(page.getBoundingClientRect().height)));
  };
  const email = prof?.email ?? '';
  const mail = `mailto:${email}?subject=${encodeURIComponent(t(`Bon de commande ${po.no} — Pubco`, `Purchase order ${po.no} — Pubco`))}&body=${encodeURIComponent(
    t(`Bonjour,\n\nVeuillez trouver ci-joint notre bon de commande ${po.no}.\nMerci de confirmer la réception et la date de livraison prévue.\n\nCordialement,`, `Hello,\n\nPlease find attached our purchase order ${po.no}.\nKindly confirm receipt and the expected delivery date.\n\nBest regards,`))}`;

  return (
    <Modal open onClose={onClose} wide title={`${t('Bon de commande', 'Purchase order')} ${po.no}`}
      footer={<>
        <a className="btn" href={mail}><Mail size={15} /> {t('Envoyer au fournisseur', 'E-mail to supplier')}</a>
        <button className="btn btn-primary" onClick={() => frame.current?.contentWindow?.print()}><Printer size={15} /> {t('Imprimer / Enregistrer en PDF', 'Print / Save as PDF')}</button>
      </>}>
      <div className="pcu-toolbar" style={{ justifyContent: 'space-between' }}>
        <span className="pcu-chips" role="group" aria-label={t('Modèle', 'Template')}>
          {LOOKS.map((l) => <button key={l.id} type="button" className={`pcu-chip${look === l.id ? ' on' : ''}`} aria-pressed={look === l.id} title={t(l.hint.fr, l.hint.en)} onClick={() => pick(l.id)}>{t(l.fr, l.en)}</button>)}
        </span>
        <span className="faint small">{t('Dans la fenêtre d’impression, choisissez « Enregistrer en PDF », puis joignez le fichier au courriel ou à la commande (Pièces jointes).', 'In the print window choose “Save as PDF”, then attach the file to the e-mail or to the order (Attachments).')}</span>
      </div>
      {!email && <p className="faint small" style={{ margin: '0 0 8px' }}>{t('Aucun courriel pour ce fournisseur : ajoutez-le dans sa fiche (Achats › Fournisseurs).', 'No e-mail for this supplier: add it on its profile (Purchasing › Suppliers).')}</p>}
      <div className="pcu-pdf-stage">
        <iframe ref={frame} scrolling="no" className="pcu-pdf-frame" style={{ height: h }} title={t('Bon de commande', 'Purchase order')} srcDoc={html} onLoad={fit} />
      </div>
    </Modal>
  );
}
