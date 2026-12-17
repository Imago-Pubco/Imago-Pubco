import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Layers, PenLine, Sparkles } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { PageHeader, RequirePermission } from '@/components/ui';

/** "Nouvelle estimation": how do you want to start? AI conversation, product configurator, or by hand. */
export function NewEstimate() {
  const { t } = useI18n();
  const nav = useNavigate();
  // The estimate is created by the editor route, which reads the chosen way from the navigation state.
  const start = (mode: 'configurator' | 'manual') => nav('/estimating/new', { replace: true, state: { mode } });
  const ways = [
    {
      key: 'ai',
      icon: <Sparkles size={26} />,
      title: t('IA Quote', 'AI Quote'),
      text: t('Parle avec l’IA : elle te pose les questions nécessaires et prépare la soumission avec toi.', 'Talk to the AI: it asks the questions it needs and prepares the quote with you.'),
      tag: t('Conversation', 'Conversation'),
      go: () => nav('/estimating/ai-quote'),
    },
    {
      key: 'configurator',
      icon: <Layers size={26} />,
      title: t('Configurateur de produits', 'Product configurator'),
      text: t('Choisis le type, le style et le modèle, remplis les spécifications et obtiens un prix budgétaire.', 'Pick the type, style and model, fill in the specifications and get a budget price.'),
      tag: t('Guidé', 'Guided'),
      go: () => start('configurator'),
    },
    {
      key: 'manual',
      icon: <PenLine size={26} />,
      title: t('Soumission manuelle', 'Manual quote'),
      text: t('Pars d’une soumission vide : client, projet et items, comme avant.', 'Start from an empty quote: customer, project and items, as before.'),
      tag: t('Libre', 'Free'),
      go: () => start('manual'),
    },
  ];
  return (
    <RequirePermission permission="estimating.edit">
      <Page>
        <PageHeader
          eyebrow={t('Estimation', 'Estimating')}
          title={t('Nouvelle estimation', 'New estimate')}
          subtitle={t('Comment veux-tu démarrer ta soumission ?', 'How do you want to start your quote?')}
          actions={<Link to="/estimating/list" className="btn">{t('Annuler', 'Cancel')}</Link>}
        />
        <div className="nq-grid">
          {ways.map((w) => (
            <button key={w.key} type="button" className="nq-card" onClick={w.go}>
              <span className="nq-ico">{w.icon}</span>
              <span className="nq-tag">{w.tag}</span>
              <strong>{w.title}</strong>
              <span className="nq-text">{w.text}</span>
              <span className="nq-go">{t('Commencer', 'Start')} <ArrowRight size={16} /></span>
            </button>
          ))}
        </div>
      </Page>
    </RequirePermission>
  );
}
