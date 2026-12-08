import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useAuth } from '@/auth/AuthContext';
import { useI18n } from '@/i18n';
import { Page } from '@/components/Page';
import { PageHeader, useToast } from '@/components/ui';
import { loadMyProfile, saveMyProfile, type MyProfile } from '@/modules/o365/signatures/localProfile';
import { SIG_VARIABLES, type SigProfile } from '@/modules/o365/signatures/types';

/** "My profile": the person's own values for every e-mail signature placeholder. */
export function ProfilePage() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<MyProfile | null>(null);
  const [form, setForm] = useState<Partial<SigProfile>>({});
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!user) return;
    loadMyProfile(user.email).then((d) => {
      setData(d);
      setForm(d.local);
      setDirty(false);
    });
  }, [user]);

  if (!user) return null;

  const save = async () => {
    setBusy(true);
    try {
      await saveMyProfile(user.email, form);
      toast(t('Profil enregistré', 'Profile saved'));
      setDirty(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <PageHeader
        eyebrow={t('Mon compte', 'My account')}
        title={t('Mon profil', 'My profile')}
        subtitle={`${user.displayName} · ${user.email}`}
        actions={
          <button className="btn btn-primary" onClick={save} disabled={busy || !dirty}>
            <Save size={16} /> {t('Enregistrer', 'Save')}
          </button>
        }
      />
      <div className="card card-pad stack">
        <div>
          <strong>{t('Informations de ma signature de courriel', 'My e-mail signature information')}</strong>
          <div className="small muted">
            {t(
              'Ce sont toutes les données que votre signature peut afficher. Selon le modèle qui vous est attribué, la signature utilise les valeurs de Microsoft 365, celles saisies ici, ou l’une puis l’autre si la première est vide.',
              'These are all the values your signature can show. Depending on the template assigned to you, the signature uses the Microsoft 365 values, the ones you type here, or one then the other when the first is empty.',
            )}
          </div>
        </div>
        {data && !data.o365 && (
          <div className="faint small">
            {t('Votre adresse courriel n’a pas été trouvée dans Microsoft 365 : la colonne de gauche reste vide.', 'Your e-mail address was not found in Microsoft 365: the left column stays empty.')}
          </div>
        )}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('Donnée', 'Field')}</th>
                <th>{data?.tenant ? `Microsoft 365 (${data.tenant})` : 'Microsoft 365'}</th>
                <th>{t('Ma valeur (profil Imago)', 'My value (Imago profile)')}</th>
              </tr>
            </thead>
            <tbody>
              {SIG_VARIABLES.map((v) => (
                <tr key={v.key}>
                  <td>
                    <strong>{lang === 'fr' ? v.fr : v.en}</strong>
                    <div className="mono faint small">{`{{${v.key}}}`}</div>
                  </td>
                  <td className="muted">{data?.o365?.[v.key] || <span className="faint">—</span>}</td>
                  <td>
                    <input
                      className="input"
                      maxLength={200}
                      value={form[v.key] ?? ''}
                      onChange={(e) => {
                        setForm({ ...form, [v.key]: e.target.value });
                        setDirty(true);
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Page>
  );
}
