# Activer Courriels (Outlook) pour une seule personne

## Voie rapide : le mode `app` (mêmes autorisations que les boîtes partagées)

Si l'application Microsoft déjà utilisée par Imago pour les boîtes partagées (`MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`) a les permissions **Mail.Read** et **Calendars.Read** en mode *Application*, rien à créer chez Microsoft. Dans la configuration du serveur :

```
M365_MODE=app
M365_APP_USERS=prenom.nom@pubco.ca
```

puis redémarrer. La page Courriels s'ouvre tout de suite pour cette adresse, sans bouton de connexion, et pour personne d'autre. Si `Calendars.Read` n'est pas accordé, les courriels s'affichent mais pas le calendrier.

À savoir : avec ces permissions, c'est Imago (et non Microsoft) qui garantit que seule votre boîte est lue. Demandez à l'administrateur Microsoft une *Application Access Policy* Exchange qui limite l'application à votre boîte.

Les sections A, B et C plus bas décrivent l'autre voie (chaque personne se connecte, application distincte), plus stricte mais plus longue.

---

But : que la page **Tâches › Courriels** lise la boîte Outlook de Ferhat, et d'aucun autre employé.
Chacun ne voit jamais que sa propre boîte (aucun administrateur ne peut lire celle d'un autre). Le texte des courriels n'est pas conservé : une tâche garde seulement le sujet, l'expéditeur, la date et le lien.

Rien n'a encore été essayé avec le vrai Microsoft 365 (voir `WORKSPACE-M365.md`). Ceci est donc un essai pilote.

## A. À demander à l'administrateur Microsoft 365 (Entra)

Créer une inscription d'application **distincte** (ne pas réutiliser celle de Business Central), pour le locataire de Pubco seulement :

| Élément | Valeur |
|---|---|
| Nom | Imago – Courriels personnels |
| Comptes pris en charge | Ce répertoire seulement (un seul locataire) |
| Adresse de redirection (Web) | `<APP_URL>/api/workspace/microsoft/callback` |
| Permissions Microsoft Graph (déléguées) | `openid`, `profile`, `offline_access`, `User.Read`, `Mail.Read`, `Calendars.Read` |
| Consentement | Accordé par l'administrateur pour l'organisation |
| Restriction | « User assignment required » = Oui, et n'assigner **que Ferhat** |
| À fournir | ID du locataire (GUID), ID de l'application (client), un secret client |

Aucune permission d'écriture, d'envoi ni de lecture de toutes les boîtes n'est demandée.
Le secret se transmet par un canal sûr, jamais par courriel ordinaire ni dans GitHub.

## B. À faire par la personne qui gère le serveur

Dans la configuration du serveur (fichier `.env`) :

```
M365_MODE=live
M365_TENANT_ID=<GUID du locataire>
M365_CLIENT_ID=<ID de l'application>
M365_CLIENT_SECRET=<secret client>
```

Vérifier que `APP_URL` et `SETTINGS_KEY` sont déjà remplis, puis redémarrer le serveur.
S'il manque une valeur, les boîtes restent éteintes et le serveur l'écrit dans ses journaux (`[m365] the personal mailboxes stay off, missing: …`).

## C. Dans Imago, par Ferhat

1. Administration › Identités : vérifier sa fiche d'employé.
2. Ouvrir Tâches › Courriels : le bouton **Connecter Outlook** apparaît.
3. Se connecter avec son compte Microsoft.

Seuls les comptes qui ont le droit `tasks.mail` voient la page Courriels. Ne pas l'accorder aux autres pendant l'essai.

## Pour tout arrêter

`M365_MODE=off` puis redémarrer. Les tâches restent.
