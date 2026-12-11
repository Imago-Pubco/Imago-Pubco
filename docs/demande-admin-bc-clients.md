# Demande à l'administrateur Business Central — onglet Clients d'Imago (lecture seule)

**Objet :** Accès en lecture seule aux clients de Business Central (environnement Production) pour l'application Imago.

Bonjour,

Imago aura un onglet **Ventes → Clients** qui affiche les clients de Business Central pour consultation seulement. Business Central reste la source officielle : Imago ne crée, ne modifie et ne supprime rien. Pour le brancher, j'ai besoin de ce qui suit.

## 1. Une application dédiée, en lecture seule

L'application Entra actuelle d'Imago crée déjà des factures d'achat : elle peut donc écrire. Je ne veux pas l'utiliser pour les clients.

1. Dans Microsoft Entra ID, créer une **nouvelle inscription d'application** (par exemple « Imago – Clients BC (lecture) »).
   - Autorisation d'API : *Dynamics 365 Business Central → API.ReadWrite.All* (type Application). Microsoft n'offre pas de version lecture seule : c'est normal, la restriction se fait à l'étape suivante.
   - Créer un secret client et me le transmettre par un canal sécurisé (pas par courriel).
2. Dans Business Central (environnement **Production**), page **Microsoft Entra Applications** : ajouter cette application, état *Activé*, et lui donner **uniquement des ensembles d'autorisations en lecture** :
   - `D365 READ`
   - lecture seule sur les tables des clients, des contacts, des adresses de livraison, des conditions de paiement, des devises, des modes de paiement et d'expédition, et des écritures client (pour les soldes)
   - **aucune** autorisation d'insertion, de modification ou de suppression.

## 2. Services web à publier (page « Services web »)

Ils donnent à Imago les champs que l'API standard n'expose pas, dont **les champs personnalisés de Pubco**. Pour chacun : *Type d'objet = Page*, *Publié* coché.

| Page | Contenu | Nom de service proposé |
|---|---|---|
| 22 | Liste des clients (centre de responsabilité, emplacement, contact, solde, solde échu, ventes, paiements) | `ImagoCustomerList` |
| 21 | Fiche client (tous les champs, y compris ceux des extensions) | `ImagoCustomerCard` |
| 300 | Adresses de livraison | `ImagoShipToAddresses` |
| 5052 | Liste des contacts | `ImagoContacts` |

Merci de me confirmer les noms réellement publiés, ainsi que :
- le **nom de l'environnement** (Production) ;
- l'**identifiant de la compagnie** (GUID) ;
- si des **champs personnalisés** de Pubco se trouvent sur une autre page que la fiche client (21), laquelle.

## 3. Ce que je ferai ensuite

Je lancerai le **diagnostic** d'Imago sur un client réel. Il indique, section par section, ce qui est lisible et ce qui est refusé (avec le code HTTP et le message de Business Central). S'il reste des refus, je vous enverrai cette liste précise pour décider comment les rendre consultables en lecture seule.

Merci !
