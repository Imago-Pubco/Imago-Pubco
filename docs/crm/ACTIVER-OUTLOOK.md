# Activer Courriels (Outlook) : pas à pas

**But :** que la page **Tâches › Courriels** affiche votre boîte Outlook, et seulement la vôtre.
Personne d'autre n'y a accès : seules les adresses inscrites à l'étape 3 sont lues, et chacune ne peut ouvrir que sa propre boîte.

**Ce qu'on utilise :** la même application Microsoft que celle des boîtes partagées (`MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`). Il n'y a **rien à créer chez Microsoft**.

Il y a 5 étapes, une dizaine de minutes en tout. Les étapes 1 à 4 se font sur le serveur ; l'étape 5, dans Imago.

---

## Où se trouve le serveur ?

Le fichier `.env` n'est **pas sur votre ordinateur** et n'est pas dans l'application : il est sur le **serveur Linux** où Imago est installé, dans le dossier **`/opt/imago-pubco`**. On y entre à distance avec une connexion **SSH** (une fenêtre noire de commandes), pas avec l'Explorateur Windows.

Il faut donc un compte sur ce serveur (nom d'utilisateur + adresse du serveur). Si vous ne l'avez pas, ou si vous ne savez pas qui l'a, **passez directement au message tout fait, tout en bas** : envoyez-le à la personne qui gère le serveur, elle fait les étapes 1 à 4 en 5 minutes, puis vous passez à l'étape 5.

---

## Étape 1. Entrer sur le serveur

Dans PowerShell (sur votre ordinateur), tapez, en remplaçant par vos informations :

```
ssh votre-utilisateur@adresse-du-serveur
```

Puis allez dans le dossier d'Imago :

```
cd /opt/imago-pubco
```

---

## Étape 2. Mettre le serveur à jour

Le serveur doit avoir la dernière version d'Imago (elle contient le mode `app`).

- **Soit** dans Imago : **Administration › Système**, carte **Mise à jour**, bouton de mise à jour.
- **Soit** sur le serveur, dans `/opt/imago-pubco` :

```
sudo git pull
sudo docker compose up -d --build
```

---

## Étape 3. Ouvrir et modifier le fichier `.env`

Toujours sur le serveur, dans `/opt/imago-pubco` :

```
sudo nano .env
```

Descendez avec les flèches. Cherchez une ligne `M365_MODE=...` :

- **Elle existe** (par exemple `M365_MODE=off`) : changez-la, ne l'ajoutez pas deux fois.
- **Elle n'existe pas** : ajoutez-la à la fin du fichier.

Les deux lignes à avoir :

```
M365_MODE=app
M365_APP_USERS=votre.adresse@pubco.ca
```

- Remplacez `votre.adresse@pubco.ca` par **l'adresse courriel de votre compte Imago**.
- Pour plusieurs personnes, séparez par une virgule. Pour l'essai, seulement la vôtre.
- Pour enregistrer et quitter nano : **Ctrl + O**, puis **Entrée**, puis **Ctrl + X**.

> Ce fichier contient déjà les réglages du serveur, dont `MS_TENANT_ID`, `MS_CLIENT_ID` et `MS_CLIENT_SECRET`. Ne changez rien d'autre.

---

## Étape 4. Redémarrer Imago

```
sudo docker compose up -d
```

Attendez une minute, puis tapez `exit` pour quitter le serveur.

---

## Étape 5. Vérifier

1. **Administration › Identités** : le bandeau beige « Les boîtes Outlook personnelles ne sont pas activées… » a disparu.
2. **Tâches › Courriels** : vos courriels s'affichent, sans bouton de connexion.
3. **Un autre compte** (si vous voulez vérifier) : la page Courriels reste « non activée » pour lui.

C'est terminé.

---

## Si ça ne marche pas

| Ce que vous voyez | Ce que ça veut dire | Quoi faire |
|---|---|---|
| Le bandeau beige est toujours là | L'étape 2 ou l'étape 4 n'est pas faite | Refaire la mise à jour (étape 2), puis `sudo docker compose up -d` |
| « Courriels : la lecture n'est pas activée pour vous » | Votre adresse n'est pas dans `M365_APP_USERS`, ou elle est écrite autrement que dans Imago | Corriger l'adresse (étape 3) puis redémarrer (étape 4) |
| « Outlook n'a pas répondu » | L'application Microsoft n'a pas la permission **Mail.Read** en mode *Application* | Demander à l'administrateur Microsoft 365 de l'accorder (consentement administrateur) |
| Les courriels s'affichent, mais pas le calendrier | Il manque la permission **Calendars.Read** (*Application*) | Même demande à l'administrateur Microsoft 365 |
| Rien ne change après le redémarrage | Une valeur manque et le serveur reste éteint | Sur le serveur : `sudo docker compose logs app --tail 50` et chercher la ligne qui commence par `[m365]` : elle nomme la valeur manquante |

---

## À savoir (sécurité)

Avec cette méthode, c'est **Imago** qui s'assure de ne lire que les boîtes de la liste. Microsoft, lui, laisse techniquement l'application lire d'autres boîtes. Demandez à l'administrateur Microsoft 365 une **Application Access Policy** (Exchange) qui limite l'application aux boîtes voulues.

Le texte des courriels n'est pas conservé : une tâche créée à partir d'un courriel garde seulement le sujet, l'expéditeur, la date et le lien.

## Pour tout arrêter

Mettez `M365_MODE=off` dans `.env` (étape 3), puis `sudo docker compose up -d`. Les tâches restent.

## Message tout fait pour la personne qui gère le serveur

> Bonjour, pour activer la lecture de ma boîte Outlook dans Imago (Tâches › Courriels), pourrais-tu faire ceci sur le serveur ?
> 1. `cd /opt/imago-pubco && sudo git pull && sudo docker compose up -d --build`
> 2. Dans `/opt/imago-pubco/.env`, mettre ces deux lignes (les modifier si `M365_MODE` existe déjà) :
>    `M365_MODE=app`
>    `M365_APP_USERS=votre.adresse@pubco.ca`
> 3. `sudo docker compose up -d`
>
> L'application Microsoft actuelle (celle des boîtes partagées) doit avoir les permissions **Mail.Read** et **Calendars.Read** en mode *Application* avec consentement administrateur. Seule mon adresse est lue. Merci !

## Autre méthode (plus stricte, plus longue)

Chaque personne se connecte elle-même avec son compte Microsoft, avec une application Microsoft distincte (`M365_MODE=live`). Voir `WORKSPACE-M365.md`, section 4.
