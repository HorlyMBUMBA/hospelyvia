# Hospelyvia — Le parcours de soins connecté

**Secteur d’activité** — Santé numérique, gestion hospitalière et clinique.

Hospelyvia centralise les dossiers patients, les rendez-vous, les consultations, les examens, les hospitalisations, la pharmacie et la facturation.

## Démarrage

Installez les dépendances avec `npm install`, configurez `.env` et MySQL, puis lancez `npm run db:setup`. Démarrez l’API avec `npm run dev:server` et l’interface avec `npm run dev` dans deux terminaux.

Pour Hostinger et la production : `npm run build`, puis `npm start` (entrée Express `server.js`). L’interface et l’API sont servies ensemble. Voir [la configuration Hostinger](docs/hostinger-deployment.md) et `.env.hostinger.example`. Ne versionnez jamais de valeurs de mots de passe ou de clés.

## Documentation technique

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Profil de l’établissement

Après la création d’un espace, l’administrateur peut renseigner le logo, l’ID NAT, le RCCM, le numéro d’impôt, le téléphone et l’adresse depuis la fenêtre d’en-tête ou les paramètres du tableau de bord. Le logo accepte les formats PNG, JPEG et WebP jusqu’à 1 Mo. Ces champs sont associés à l’établissement et sont disponibles pour les futurs en-têtes de rapports.

Appliquez le schéma avec `npm run db:setup`. La commande ajoute les champs manquants de manière idempotente et conserve les données des établissements existants.

## Validation des espaces par le super administrateur

Les nouveaux espaces sont enregistrés avec le statut `pending` et ne peuvent pas accéder au tableau de bord avant approbation. Le super administrateur ouvre **Administration** en bas de la page publique et peut valider ou suspendre chaque espace. Les connexions des établissements sont vérifiées par rapport au statut actuel.

Avant le premier démarrage, définissez dans `.env` une valeur privée de `JWT_SECRET` d’au moins 32 caractères aléatoires (par exemple avec `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`). Ne réutilisez pas une clé d’exemple ou une valeur déjà publiée.

Les identifiants du super administrateur sont conservés dans la table MySQL `users`, avec le rôle `super_admin` et sans clinique associée (adresse e-mail et hash bcrypt).

```powershell
npm run db:setup
npm run admin:setup
npm run server
```

La commande `admin:setup` demande l’adresse e-mail et un mot de passe masqué deux fois (12 caractères minimum, 72 octets maximum). Elle crée ou remplace le compte unique dans MySQL et invalide ses anciennes sessions, sans redémarrage de l’API. `npm run admin:verify-password` vérifie le mot de passe enregistré en base. Aucun mot de passe par défaut n’est créé. L’accès Administration reste protégé par une session HttpOnly et une limite de tentatives.

Pour transférer une ancienne configuration locale, exécutez une fois `npm run admin:migrate-env`. Cette commande conserve le hash existant, refuse d’écraser un compte différent en base, puis supprime les deux anciennes variables du fichier .env après vérification.

Sur la page publique, chaque carte de fonctionnalité ouvre une page de détail dédiée, dans la langue sélectionnée. L’URL permet le partage direct de la page et la navigation retour du navigateur revient à la liste.

## Utilisateurs et droits d’accès

L’administrateur d’une clinique peut ouvrir **Utilisateurs et accès** pour inviter, modifier, désactiver, réactiver ou supprimer des comptes `clinic_user`. Les droits sont définis par module et par action (lecture, création, modification, suppression) ; une action d’écriture implique aussi la lecture. Le serveur vérifie les droits sur les API des modules patients et rendez-vous. Les autres modules répertoriés dans la matrice ne disposent pas encore tous d’API métier.

L’envoi des invitations nécessite une configuration SMTP dans `.env` : `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, et `MAIL_FROM`, ainsi que `SMTP_USER` et `SMTP_PASSWORD` si le serveur de courrier l’exige. `APP_BASE_URL` doit être l’URL publique de l’application (par exemple `https://clinic.example.com`) afin que le lien d’activation pointe vers le bon site. Une invitation expire après 24 heures ; l’administrateur peut la renvoyer depuis la liste des utilisateurs. Après changement d’adresse e-mail, le compte doit accepter une nouvelle invitation avant de pouvoir se connecter.

Après avoir configuré ces variables, appliquez le schéma avec `npm run db:setup` puis redémarrez l’API. En production, utilisez HTTPS et conservez les identifiants SMTP dans un gestionnaire de secrets plutôt que dans un fichier versionné.

## File et historique des consultations

Dans **Utilisateurs et accès**, l’administrateur peut associer chaque compte clinique à un médecin du répertoire. Il attribue au compte les droits **Consultation → Lire** et **Créer**. Après connexion (ou reconnexion pour actualiser l’association), le médecin voit la file de ses rendez-vous du jour, l’âge du patient, son entité d’affiliation (« Privé », OCC, etc.) et ses antécédents. L’accès à l’historique est limité aux patients qui ont déjà eu un rendez-vous affecté à ce médecin dans la clinique.

La fiche affiche les consultations antérieures enregistrées. Chaque consultation utilise les champs `IDCons` (auto-incrémenté), `idmed`, `IdPat`, `dateCons`, `HeureCons`, `plainte`, `examenClinique`, `Diagnostic`, `trait_soins`, `hma` et `CA`, ainsi que les clés techniques nécessaires à l’isolation par clinique, au lien facultatif avec le rendez-vous et à l’audit. Les six champs narratifs sont des `MEDIUMTEXT`; leurs zones de saisie s’agrandissent au fil du contenu. Pour chaque rendez-vous en attente, le médecin peut consigner ces informations; l’enregistrement crée l’historique et marque le rendez-vous comme réalisé dans la même transaction. `npm run db:setup` crée la table `consultation` et copie, sans les supprimer, les entrées de l’ancien historique `consultations`.

## Patients et entités d’affiliation

Le répertoire des patients authentifiés est enregistré dans MySQL et isolé par clinique. `npm run db:setup` crée les tables `entite`, `patient` et `patient_relations`, puis ajoute l’entité obligatoire **Privé** à chaque clinique déjà enregistrée. Les inscriptions futures reçoivent aussi cette entité. Les entités d’affiliation (par exemple OCC ou DGI) sont gérées depuis **Patients → Gérer les entités** ; `code_entite` est auto-incrémenté. Un patient sans entreprise est rattaché à **Privé**.

Les dossiers couvrent les coordonnées, le sexe, la date et le lieu de naissance, la catégorie, la profession, l’état civil et les antécédents. Les liens parent/enfant et conjoint sont conservés comme relations multiples ; `idParent` est aussi maintenu pour le parent de référence.

## Rendez-vous

Exécutez `npm run db:setup` pour créer ou harmoniser la table `rendezvous`. Chaque rendez-vous conserve la date, l’heure, le patient, `idmed`, le motif, le statut et, lorsqu’il est réalisé, sa date de réalisation. `idmed` est une clé étrangère vers `medecin.idmed` ; la spécialité est affichée depuis `medecin.idspec` → `specialite.idSpec` et n’est pas recopiée dans le rendez-vous. Le formulaire ne permet donc pas de choisir une spécialité incompatible avec le médecin.

Les statuts disponibles sont planifié, confirmé, réalisé, annulé et absent. Un rendez-vous peut être modifié tant qu’il est planifié ou confirmé ; les statuts réalisé, annulé et absent sont finaux. Marquer un rendez-vous comme réalisé renseigne `DateRealisee` côté serveur. Les annulations conservent l’historique. Plusieurs patients peuvent être affectés au même médecin au même horaire ; la file de consultation les présente par heure puis dans l’ordre d’enregistrement, afin que le médecin les consulte l’un après l’autre. En revanche, un même patient ne peut pas avoir deux rendez-vous actifs à la même date et heure. Les clés étrangères imposent un patient de la clinique du rendez-vous et un médecin existant ; un patient qui a des rendez-vous ne peut pas être supprimé.

Lorsqu’une ancienne table `rendezvous` utilise encore `Service` et `medecin` en texte, `npm run db:setup` la conserve sous `rendezvous_legacy_backup`, puis migre les lignes dont le patient, le médecin et le statut peuvent être reliés sans ambiguïté. Les rendez-vous non migrés (par exemple médecin introuvable, statut non pris en charge ou date de réalisation absente) restent intégralement dans la sauvegarde ; la commande affiche leur nombre et les motifs. Corrigez ces données dans la sauvegarde avant de relancer la migration, plutôt que d’attribuer un médecin ou un statut au hasard.

### Empreintes digitales

Le projet ne contient pas de pilote ni de SDK de lecteur biométrique. L’écran accepte un gabarit Base64 fourni par un SDK compatible ; il ne capture pas directement un doigt. La recherche compare exactement le gabarit reçu : pour identifier une empreinte sur plusieurs captures, le SDK doit produire un gabarit déterministe ou fournir son propre mécanisme de comparaison. Aucune image brute n’est stockée. Le serveur chiffre le gabarit avec AES-256-GCM et construit un index HMAC pour la recherche exacte. Le consentement du patient est requis.

Générez une clé aléatoire et conservez-la dans un gestionnaire de secrets ou dans le `.env` local :

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Renseignez le résultat dans `BIOMETRIC_ENCRYPTION_KEY` (64 caractères hexadécimaux), puis redémarrez l’API. Ne changez pas cette clé après l’enregistrement de gabarits : ils deviendraient inutilisables pour la recherche. N’utilisez ces données biométriques en production qu’après intégration et validation du SDK du lecteur, du transport HTTPS, des règles de consentement et des exigences légales applicables.

Pour migrer une ancienne table `super_admins` vers `users`, lancez `npm run admin:migrate-users`. Les identifiants sont conservés et l’ancienne table est renommée `super_admins_legacy_backup`.

Le formulaire « Se connecter » reconnaît les comptes `super_admin` et ouvre leur espace Administration. Ces comptes n’ont pas de clinique associée (`clinic_id = NULL`). Le lien Administration reste disponible. `npm run test:auth` vérifie les connexions dans une base MySQL temporaire isolée (créée puis supprimée ; droits CREATE/DROP DATABASE requis).

## Abonnements des cliniques

Dans **Administration → Gérer l’abonnement**, le super administrateur peut attribuer une offre, définir les dates de début et de fin (fin incluse), choisir les modules dans la limite de l’offre, suspendre/réactiver l’abonnement et renouveler sa période. Chaque enregistrement est historisé avec son auteur et un motif facultatif.

- **Évaluation** : gratuite, tous les modules par défaut pendant exactement 30 jours (date de fin = début + 29 jours).
- **Standard** : tableau de bord, patients, rendez-vous, dossiers médicaux, constantes, consultations, prescriptions et facturation.
- **Professionnel** : Standard + recommandations et résultats d’examens, hospitalisation, surveillance des constantes, pharmacie et rapports. Par défaut, la maternité est incluse uniquement dans l’évaluation ; cette répartition est modifiable dans le catalogue des offres.

Les modules de Standard et Professionnel peuvent être réduits pour chaque clinique. Le tableau de bord reste inclus. Les droits effectifs sont l’intersection des droits de l’utilisateur et des modules de l’abonnement, même pour l’administrateur de clinique. L’API contrôle la période et les droits à chaque requête ; les menus sont actualisés à la connexion, au retour sur la fenêtre et toutes les 60 secondes. Les périodes utilisent des dates UTC. Un abonnement futur, expiré ou suspendu bloque l’accès clinique, sans supprimer ses données.

La commande idempotente `npm run db:subscriptions` crée `clinic_subscriptions` et `clinic_subscription_events`, puis attribue une évaluation aux cliniques actives qui n’ont pas d’abonnement. Elle conserve tous les abonnements existants. Les nouvelles cliniques reçoivent leur évaluation à la première approbation ; une réactivation ne réinitialise pas l’évaluation. `npm run db:setup` inclut aussi cette migration.

`npm run test:auth` vérifie la connexion, les limites des offres, l’expiration, la suspension, le renouvellement et l’historique dans une base temporaire isolée.

## Catalogue des offres et recherche de cliniques

Dans **Administration**, le champ **Rechercher une clinique** recherche en base par nom, identifiant exact, nom ou e-mail de l’administrateur. La recherche n’est pas limitée aux premières cliniques déjà affichées ; chaque résultat permet de gérer le statut et l’abonnement.

**Configurer les offres** permet de définir les modules d’Évaluation, Standard et Professionnel et le tarif USD de chaque offre. L’évaluation reste gratuite à 0,00 USD pour ses 30 jours. Standard et Professionnel acceptent un tarif configurable, de 0 à 999999,99 USD, avec une période tarifaire au mois, à l’année ou pour la période d’abonnement. Un montant vide signifie « À configurer ».

Les tarifs sont enregistrés en décimal à deux chiffres dans `subscription_plans`, avec la liste des modules et une version. Les modifications sont historisées dans `subscription_plan_events`. Une modification concurrente périmée est refusée afin de ne pas écraser une configuration plus récente.

Les cliniques utilisant tous les modules de l’offre suivent sa nouvelle configuration. Celles ayant une sélection particulière conservent cette restriction dans la limite des nouveaux modules autorisés. Le retrait d’un module s’applique aux sessions existantes et aux nouvelles souscriptions. Le tableau de bord reste obligatoire. Les paramètres individuels d’abonnement affichent le tarif courant du catalogue.

Relancez `npm run db:subscriptions` après cette mise à jour pour créer le catalogue et les tables d’historique. La migration ne remplace pas les tarifs ou modules déjà configurés pour Standard et Professionnel.

## Tableau de bord super administrateur

L’espace Administration propose un menu flottant : Tableau de bord, Cliniques, Validations, Abonnements et Offres et tarifs. La vue d’ensemble présente les cliniques actives, les demandes en attente, les abonnements expirés et les échéances des sept prochains jours. Chaque indicateur ouvre la liste avec le filtre correspondant. Les statistiques restent globales lorsqu’une recherche de clinique est effectuée. Sur mobile, le menu devient une barre flottante en bas de l’écran.

## Ajouter une clinique depuis la super administration

Le bouton **Ajouter une clinique**, disponible dans le menu latéral et en haut du tableau de bord, ouvre un formulaire en trois étapes : établissement, compte administrateur, puis abonnement et vérification. Il permet de renseigner le nom, l’ID NAT, le RCCM, le numéro d’impôt, le téléphone, l’adresse et un logo PNG/JPEG/WebP de 1 Mo maximum. Le nom de la clinique, le nom de son administrateur, son e-mail et un mot de passe confirmé de 12 caractères minimum (72 octets maximum) sont obligatoires.

Le super administrateur choisit le statut initial (validée ou en attente), l’offre, les dates et les modules autorisés par cette offre. La fin de l’évaluation est calculée pour une période de 30 jours. L’enregistrement crée en une seule transaction la clinique, le compte clinic_admin avec un hash bcrypt, l’entité Privé, l’abonnement et son historique. Un e-mail déjà utilisé est refusé sans conserver de clinique partielle. La création conserve la session du super administrateur et affiche la nouvelle clinique dans les résultats de recherche.

## Modifier une clinique existante

Dans **Administration → Cliniques**, recherchez l’établissement puis cliquez sur **Modifier les informations**. Le formulaire prérempli permet de modifier le nom, l’ID NAT, le RCCM, le numéro d’impôt, le téléphone, l’adresse et le logo (remplacement ou retrait). Les champs facultatifs peuvent être effacés. Les données sont validées côté serveur ; une modification concurrente du profil est refusée et le formulaire propose de recharger les dernières informations. Après enregistrement, la clinique reste retrouvable par son identifiant, même si son nom change. Les sessions cliniques récupèrent aussi le profil actualisé au retour sur la fenêtre ou lors du rafraîchissement périodique.

## Offres publiques et suivi de l’abonnement

La page d’accueil présente les trois offres dans **Nos offres** : modules et tarifs USD issus du catalogue MySQL. L’évaluation est gratuite pendant 30 jours ; un tarif payant non renseigné apparaît « Sur demande ». Le catalogue public est actualisé à l’ouverture de la page, au retour sur la fenêtre et chaque minute ; il ne publie aucune information d’audit ou de clinique.

L’administrateur de clinique dispose de **Mon abonnement**, avec l’offre, le tarif courant, les dates de début et de fin incluse, les jours restants, la progression de la période, les modules et les 20 dernières modifications de son abonnement. Cet historique est limité à sa clinique et ne publie pas les notes internes ou les identités d’audit du super administrateur.

Une bannière et une notification apparaissent dans l’espace clinique dès sept jours avant l’échéance, puis signalent spécialement la veille et le dernier jour. Le suivi est actualisé à la connexion, au retour sur la fenêtre et toutes les 60 secondes. La fin de validité et les calculs utilisent des dates UTC. Les renouvellements sont effectués par le super administrateur. Les alertes sont intégrées à l’application.

Vérifications : `npm run test:subscription-progress` pour les dates limites et `npm run test:auth` pour les offres publiques, les droits et l’historique de chaque clinique.

## Examens sur place, orientations externes et facturation

Dans la consultation, chaque examen peut être recommandé **Sur place** ou **Autre clinique / laboratoire**. Le médecin peut saisir une destination ou reprendre une destination déjà utilisée par sa clinique. Après enregistrement, **Enregistrer la destination**, **Marquer comme orienté** et **Bon d’orientation / imprimer** permettent de préparer le parcours du patient. Un examen déjà recommandé peut aussi être orienté ailleurs s’il n’a pas été réalisé, n’a pas de résultat et n’est pas déjà facturé.

Le bon contient l’établissement d’origine, le patient, le prescripteur, la destination et l’examen. Son impression ne transmet aucune donnée à l’établissement externe et ne modifie pas le statut. Le suivi distingue **À orienter**, **Orienté — résultat attendu** et **Résultat externe reçu**. Les accès restent limités à la clinique d’origine et aux droits du médecin prescripteur ou du personnel autorisé aux résultats.

Dans **Résultats des examens → Orientations externes**, un utilisateur autorisé peut recevoir le compte rendu sous forme de texte ou d’un document PDF/PNG/JPEG/WebP de 1 Mo maximum. La destination doit avoir été confirmée. Le document reste consultable dans la consultation et dans le dossier du patient. Le résultat externe est enregistré avec le statut technique Externe et ne devient jamais un acte local à facturer.

Dans **Paiement des factures → Configurer les tarifs de la clinique**, l’écran Tarifs des examens permet de sélectionner une catégorie ou un examen, sans saisir de code. La priorité est : tarif de l’examen, tarif de la catégorie, puis ancien tarif général EXAM-GENERAL s’il existe. Les propositions automatiques portent uniquement sur les examens locaux réalisés ; les autres actes restent disponibles selon le parcours habituel. Le panier affiche le total, évite de proposer deux fois le même acte et verrouille le prix ainsi que la quantité des examens liés. Le serveur contrôle le tarif courant, refuse les examens externes et empêche une deuxième facturation du même acte.

Migration : `npm run db:exam-referrals` (aussi incluse dans `npm run db:setup`). Les examens existants restent sur place ; la migration ne supprime ni résultats ni factures. Test isolé complet : `npm run test:exam-referrals`.
# Paramètres de la clinique

Le menu **Paramètres**, réservé aux administrateurs de clinique, propose les catalogues **Entités patients**, **Chambres** et **Spécialités et services**. Chaque catalogue permet de rechercher, ajouter, modifier et supprimer les éléments propres à la clinique. Le bouton **Informations de la clinique** conserve l’accès au profil de l’établissement.

L’entité **Privé** et les spécialités historiques communes sont protégées. Les nouvelles spécialités et les nouveaux services sont privés à la clinique. Les suppressions sont refusées lorsqu’un élément est utilisé ; une chambre ayant un historique de séjour ou de transfert est conservée. La capacité d’une chambre ne peut pas devenir inférieure au nombre de patients présents.

Migration idempotente : `npm run db:clinic-settings` (également incluse dans `db:setup`). Vérification sur une base temporaire isolée : `npm run test:clinic-settings`.


## Facturation automatique et impression A4

**Facturation → Factures et paiements** affiche les patients à gauche et le détail du parcours sélectionné à droite (disposition empilée sur mobile). Le catalogue affiche aussi le calcul automatique des médicaments livrés et la devise des nouvelles factures (CDF par défaut, USD disponible). Les abonnements de la plateforme restent distincts de la facturation patient.

La migration `npm run db:automatic-billing` active les nouveaux actes sans rejouer les soins historiques déjà présents. Les actes déjà facturés restent inchangés. Une recommandation d’examen antérieure devient facturable si l’examen est réalisé après activation. Les séjours en cours sont suivis à partir de la date d’activation.

La facture est alimentée après chaque enregistrement de prélèvement, consultation, examen interne réalisé, soin infirmier, surveillance hospitalière, admission/sortie ou livraison de médicament. La synchronisation se répare lors de la consultation des factures et avant un règlement ; un suivi périodique complète les journées des séjours en cours. L’écran ouvert se rafraîchit toutes les 20 secondes et lorsqu’il reprend le focus.

Les rendez-vous constituent le lien principal du parcours ; une hospitalisation associée à une consultation reprend sa facture. Une hospitalisation sans consultation possède son propre parcours. Les consultations directes du même patient, à la même date, sont regroupées. Les liens cliniques doivent donc être renseignés pour réunir les prestations dans une même facture.

Codes de tarifs : CONSULTATION, VITALS, HOSPITAL_DAY (ou ROOM-ID), NURSING (un soin enregistré), HOSPITAL_VITALS (une surveillance). Le prix unitaire des médicaments est calculé automatiquement à la livraison : **tproduit.pua × tproduit.marge_det × tdevise_taux.taux**, puis arrondi à deux décimales et multiplié par la quantité effectivement livrée. Le produit réellement livré fournit le prix d’achat et la marge en cas de substitution. Le taux retenu est le dernier dont date_taux est antérieure ou égale à la date de livraison (num_taux décroissant en cas d’égalité) ; un taux futur est ignoré. Un prix d’achat ou une marge manquants, ou un taux manquant/invalide, maintiennent la ligne en attente de tarification. Le prix calculé et ses composantes sont conservés dans pharmacy_delivery_events. Les anciens tarifs manuels DRUG-ID ne sont plus utilisés pour les nouvelles livraisons ; les montants déjà facturés restent conservés. Le sélecteur de médicaments donne un aperçu du calcul, sans saisie manuelle du prix. Les médicaments non livrés et les examens externes sont exclus. Chaque date de séjour est comptée une seule fois, entrée et sortie incluses ; un changement de chambre en cours de journée est pris en compte le lendemain.

Un tarif absent produit une ligne **À tarifer**, jamais un acte considéré comme gratuit. Les sous-totaux sont signalés provisoires et le règlement est bloqué tant qu’il manque un tarif. Après tarification, le prix acquis d’une ligne est conservé ; une modification du catalogue ne réécrit pas les factures déjà tarifées. Les montants de devises différentes sont présentés séparément. Le changement de devise ne convertit pas les tarifs.

Le bouton **Imprimer la facture A4** ouvre un document privé avec l’identité de la clinique, les informations patient, le détail et les sous-totaux par rubrique, le total, les versements et le solde. Le document porte la mention provisoire si nécessaire et peut être imprimé ou enregistré en PDF par le navigateur. Aucune signature ni aucun cachet n’est fabriqué.

Test sur base temporaire isolée : `npm run test:automatic-billing`. Le test couvre les enregistrements cliniques, les livraisons/substitutions, les tarifs absents, les prix acquis, les doublons, les accès entre cliniques, la sortie et l’impression A4.

## Rôles multiples des utilisateurs de clinique

Dans **Utilisateurs et accès**, l’administrateur clinique peut attribuer plusieurs rôles : **Accueil**, **Infirmier**, **Médecin**, **Laboratoire**, **Pharmacie** et **Facturation / Caisse**. L’action **Rôles** modifie uniquement les affectations, sans modifier l’e-mail, le statut, les autorisations individuelles ou le médecin lié et sans renvoyer d’invitation. Les rôles peuvent également être sélectionnés à la création ou lors de la modification complète du compte.

Les permissions effectives correspondent à l’union des rôles et des autorisations individuelles. Les limites de l’abonnement s’appliquent ensuite ; les restrictions métier, notamment l’association et l’affectation au médecin, sont conservées. Le rôle Médecin seul ne donne pas accès au répertoire complet des patients. Les rôles métier ne modifient jamais les statuts techniques clinic_user, clinic_admin et super_admin et ne permettent pas de gérer les comptes ou paramètres administrateurs.

Les utilisateurs existants gardent exactement leurs permissions individuelles et démarrent sans rôle préattribué. Retirer un rôle retire ses permissions dérivées ; des droits identiques accordés individuellement ou par un autre rôle restent actifs. La modification complète d’un compte par un ancien client qui n’envoie pas roleIds conserve les affectations existantes. Les droits serveur sont relus à chaque requête ; l’interface actualise la session à la reprise du focus ou dans un délai d’une minute.

Les affectations sont enregistrées dans clinic_user_roles avec une clé étrangère composite garantissant l’appartenance à la clinique. Les modifications sont transactionnelles et historisées dans clinic_user_role_events. Les affectations sont nettoyées à la suppression du compte, tandis que l’historique de leurs changements est conservé.

Migration additive et idempotente : `npm run db:clinic-user-roles`, également incluse dans `db:setup`. Elle ne modifie aucun champ de permissions existant. Test : `npm run test:clinic-user-roles` (base temporaire et serveur SMTP de test local, sans envoi d’e-mails externes). Le test couvre le cumul, le retrait sur une session ouverte, la conservation des accès existants, les anciens clients, les limites d’abonnement, l’isolation entre cliniques et médecins, les comptes désactivés, les invitations et l’activation, les transactions et le journal d’affectation. Le test `npm run test:auth` couvre aussi les connexions et accès administrateurs existants.

## Accès des médecins par service

Dans **Utilisateurs et accès → Services**, l’administrateur peut attribuer plusieurs services supplémentaires à un utilisateur lié à un médecin. Son service principal reste accessible. Le rôle Médecin ou les permissions de consultation nécessaires et les modules de l’abonnement restent requis.

Dans **Consultation**, le filtre **Patients des services autorisés** affiche tous les services accessibles ou un service précis. Le service du patient correspond au service du médecin auquel son rendez-vous, sa consultation ou son hospitalisation est affecté. Le répertoire et le dossier patient tiennent également compte de ces affectations. Un médecin peut commencer une consultation pour un rendez-vous d’un service autorisé ; il reste l’auteur de ses actes. Les actes et prescriptions des autres médecins conservent leurs restrictions de modification.

Les autorisations supplémentaires sont limitées à la clinique et enregistrées avec un historique. Leur retrait est pris en compte à la requête suivante ; la liste ouverte se rafraîchit au retour sur la fenêtre et toutes les 30 secondes. Les consultations déjà réalisées par le médecin restent accessibles. Les autorisations individuelles existantes sont conservées.

Migration additive : `npm run db:doctor-services`, également incluse dans `db:setup`. Aucun service supplémentaire n’est attribué automatiquement aux comptes existants. Test isolé : `npm run test:doctor-services` (affectation multiple, retrait, consultations, dossiers, isolation entre cliniques et protection des actes des autres médecins).

## Entreprises, patients affiliés et tiers payant mensuel

Le menu **Facturation → Entreprises et tiers payant** propose trois onglets : **Entreprises et contrats**, **Patients affiliés**, **Relevés et règlements**. L’admin clinique configure le contrat (pourcentage, rubriques couvertes, devise et plafond facultatif **par facture**) puis rattache les patients avec un numéro et des dates de couverture. **L’entité du patient est son entreprise** : `patient.code_entite` est le rattachement de référence. Les entités existantes (sauf Privé) apparaissent automatiquement dans les contrats, initialement inactifs et à configurer. Aucun deuxième rattachement n’est requis. `Privé` reste à la charge du patient. Le formulaire Patients affiliés permet de préciser numéro et dates et met aussi à jour l’entité du patient. Une modification depuis la fiche patient prend effet pour les nouvelles prises en charge ; les anciennes factures gardent leur entreprise.

Les factures à partir de la date de début du contrat actif, et dans les éventuelles dates individuelles de couverture, reçoivent automatiquement une part entreprise à leur consultation ou avant règlement. Les soins non couverts et le complément restent à la charge du patient. Le contrat est conservé par facture : modifier un contrat ou réaffilier le patient ne réécrit pas les prises en charge déjà créées. Les factures entièrement réglées avant affiliation ne sont pas rouvertes. Une affiliation antidatée peut couvrir les factures encore non affectées de cette période ; renseignez donc ses dates avec soin. Une facture d’une autre devise n’est pas couverte par ce contrat.

Pour chaque entreprise, choisissez le **mois de facturation** et la devise, puis **Préparer / compléter le relevé**. Les factures avec tarifs manquants et les hospitalisations en cours restent en attente. Le relevé est une **situation actualisée**, pas un arrêté comptable figé : des prestations saisies ultérieurement mettent à jour sa part entreprise selon le contrat conservé, y compris après préparation. Un plafond par patient et par mois, la clôture comptable définitive, les remboursements et les conversions de devises ne sont pas inclus.

Sélectionnez les factures, saisissez le versement puis **Vérifier la répartition**. L’aperçu montre l’affectation aux plus anciennes factures sélectionnées et le crédit restant. **Confirmer le règlement** enregistre un versement global et ses affectations atomiquement dans les paiements habituels des factures. Une facture ne devient payée que lorsque ses parts patient **et** entreprise sont réglées. Le formulaire individuel est limité au solde patient ; les règlements entreprises passent par ce nouvel écran.

Un versement peut être conservé entièrement ou partiellement en crédit. **Utiliser ce crédit** permet de régler les factures sélectionnées d’un autre mois, dans la même devise. L’historique des versements/crédits est présenté toutes périodes, tandis que les totaux du relevé portent sur le mois choisi. La séparation des devises est stricte. Les nouvelles tentatives d’une même demande ne dupliquent pas le versement et les écritures concurrentes sont sérialisées.

Un utilisateur ayant le droit de suppression Facturation peut **Annuler le versement** avec motif. Les affectations sont contrepassées par des écritures négatives dans le journal des factures : l’original et le motif sont conservés, les soldes et statuts sont rétablis, aucun paiement n’est effacé. Toutes les modifications de contrats, affiliations et règlements sont historisées. L’archivage d’une entreprise empêche les nouvelles prises en charge mais conserve ses créances et règlements.

Le relevé imprimable A4 paysage contient entreprise, période, patients, numéros d’affiliation, factures et montants, sans diagnostics ni détail des soins. Il est accessible uniquement au personnel autorisé de la clinique. Il n’est pas envoyé automatiquement à l’entreprise.

Migration additive et idempotente : `npm run db:company-billing` (également incluse dans `db:setup`). Elle crée les tables et lie chaque contrat à une entité unique de sa clinique. Les anciens contrats sont rapprochés par nom ; une entité est créée si nécessaire. Les entités existantes sans contrat deviennent des profils inactifs. Aucun solde, paiement ou rattachement patient existant n’est modifié. Le nom est partagé entre les paramètres Entités patients et la facturation ; les prises en charge historiques sont conservées. Tests sur base temporaire isolée : `npm run test:company-billing`. Régression des parcours et règlements individuels : `npm run test:automatic-billing`.

## Facture détaillée ou regroupée

Dans **Facturation → Factures et paiements**, le sélecteur **Type de facture** propose **Regroupée — totaux par rubrique** (par défaut) et **Détaillée — toutes les prestations**. Le mode regroupé présente un seul montant pour Laboratoire et examens, Médicaments livrés et chaque autre rubrique. Le nombre d’ordonnances distinctes reste indiqué pour les médicaments ; une ordonnance livrée en plusieurs fois ne compte qu’une fois. Le mode détaillé affiche chaque examen et chaque médicament effectivement facturé, avec quantité, prix unitaire et montant.

L’impression A4/PDF reprend le choix affiché (`/api/invoices/:id/print?format=grouped` ou `format=detailed`). Il s’agit de deux présentations de la même facture : ni numéro, ni actes enregistrés, ni total, ni paiements, ni parts entreprise/patient ne changent. Une rubrique contenant un tarif manquant reste signalée À tarifer et les règles de blocage du règlement sont conservées.

Vérification : `npm run test:invoice-presentation` et `npm run test:automatic-billing`.

## Tarifs de la clinique par onglet

**Facturation → Configurer les tarifs de la clinique** répartit les tarifs dans sept onglets : Consultations, Prélèvements, Soins et surveillance, Séjour et chambres, Laboratoire et examens, Médicaments et devise, Autres prestations. Chaque rubrique rassemble son formulaire et sa liste, avec recherche, statut et actions selon les droits du compte. Les compteurs des onglets indiquent les tarifs actifs. Les formulaires restent montés lors du changement d’onglet pour conserver les saisies en cours.

Les soins NURSING et HOSPITAL_VITALS sont regroupés dans Soins et surveillance ; les anciens codes DRUG restent visibles dans Médicaments et devise. Les calculs et la devise conservent leur écran spécifique ; les examens conservent la tarification par catégorie ou examen. Aucune migration ou modification des tarifs existants n’est nécessaire. La navigation fonctionne avec les flèches gauche/droite, Début et Fin, et s’adapte aux petits écrans.

Les lignes **À tarifer** de la facture disposent d’un bouton **Configurer le tarif**, pour les comptes disposant des droits de création ou modification des tarifs. Il ouvre une fenêtre sur l’onglet correspondant, sans perdre le patient ni la facture sélectionnés. Lorsqu’un tarif automatique connu existe déjà, son formulaire de modification est proposé. Après enregistrement d’un tarif, la facture est actualisée et la fenêtre se ferme. Le calcul des médicaments conserve ses règles particulières : le raccourci donne accès à la vérification de la formule ; les données du produit et des taux restent à corriger dans leurs catalogues respectifs.

Pour les examens **À tarifer**, le raccourci transmet désormais l’identifiant du catalogue et sa catégorie depuis l’acte d’examen lié à la facture. Le formulaire s’ouvre sur **Un examen précis**, avec catégorie et examen présélectionnés et le focus sur le prix. Depuis une rubrique regroupée contenant plusieurs examens en attente, la liste **Examen à tarifer** permet de choisir l’acte concerné ; en vue détaillée, le bouton cible la ligne exacte. Le choix d’un tarif de catégorie reste disponible sans perdre la catégorie sélectionnée. Aucun rapprochement par libellé n’est effectué ; un rattachement incomplet au catalogue est signalé pour vérification.

En mode **Détaillée — toutes les prestations**, les lignes sont organisées par type : Consultations, Prélèvements et constantes, Recommandations d’examens, Prescriptions — Médicaments livrés, Soins infirmiers, Surveillance hospitalière, Séjour et chambres, Actes et divers. Seules les rubriques présentes apparaissent, chacune avec son sous-total et toutes ses lignes. Les médicaments mentionnent le numéro d’ordonnance lorsqu’il est disponible. L’écran et l’impression utilisent les mêmes rubriques, sans ajouter au total général les sous-totaux d’affichage. Les recommandations externes et les médicaments non livrés restent exclus de la facturation.

## Détail des factures depuis le relevé entreprise

Dans **Entreprises et tiers payant → Relevé mensuel**, chaque facture possède une action **Voir le détail**. Elle ouvre la même présentation que **Factures et paiements**, par défaut en **Détaillée — toutes les prestations**, avec rubriques, sous-totaux, ordonnances, historique des paiements et soldes entreprise/patient. Le bouton **Retour au relevé** conserve la sélection des factures et le mois. La consultation du détail n’enregistre aucun règlement ; l’apurement reste dans les versements entreprises.

Le sélecteur **Type de relevé** propose **Synthétique — montants par facture** (par défaut, sans détail des prestations) et **Détaillée — toutes les prestations**. **Imprimer le relevé** reprend ce choix en A4 paysage/PDF. Le relevé détaillé ajoute les prestations de chaque facture du mois, par type, avec les numéros d’ordonnance disponibles. Ces sous-totaux sont descriptifs et ne sont pas ajoutés au montant global. Aucun diagnostic n’est inclus et aucun envoi automatique à l’entreprise n’est réalisé.

Le détail est chargé uniquement à l’ouverture et limité à une facture rattachée à l’entreprise de la clinique connectée. Les tests `test:company-billing` vérifient la correspondance avec les factures habituelles, les deux impressions et les refus d’accès entre entreprises/cliniques ; `test:automatic-billing` vérifie les parcours existants.

## Tableau de bord : situation des entreprises

L’administrateur clinique et les utilisateurs disposant du droit **Facturation → Lecture** (notamment le rôle **Facturation / Caisse**) voient **Situation des entreprises** sur le tableau de bord principal. Le même tableau est disponible dans **Entreprises et tiers payant → Situation des entreprises** ; l’action **Voir les relevés** y ouvre l’entreprise et sa devise.

Trois indicateurs et une ligne par entreprise/devise présentent **Part entreprise**, **Réglé entreprise** et **Solde entreprise**. Les prises en charge préparées et non préparées sont incluses, les factures annulées sont exclues. Les actes en attente de tarification sont signalés : leurs montants restent provisoires. Les règlements comptabilisés sont les affectations aux factures, après contrepassations. Les avances non affectées figurent séparément en **Crédit disponible** ; elles ne diminuent pas artificiellement les créances.

Les filtres proposent la recherche d’entreprise, un mois de **facturation** facultatif, la devise et les soldes dus uniquement. Sans mois, toutes les périodes sont incluses. Pour un mois donné, Réglé entreprise correspond aux paiements affectés aux factures de ce mois, quelle que soit la date du versement ; il ne s’agit pas des encaissements reçus pendant ce mois. Les crédits disponibles restent toutes périodes. Les indicateurs suivent les filtres ; CDF et USD ne sont jamais additionnés ni convertis.

Actualisation à l’ouverture, chaque minute, au retour sur la fenêtre et via **Actualiser**. Les agrégats sont lus dans une transaction cohérente et restent limités à la clinique connectée. Aucun diagnostic ou détail patient n’est renvoyé par l’API du tableau financier. Les autres droits et les limites d’abonnement sont conservés. Test isolé `npm run test:company-billing` : sommes, paiements partiels, crédits, annulations, filtre mensuel, devises, accès du rôle financier et isolation entre cliniques.

## Administration des médicaments et stock

La pharmacie dispose de **Situation de stock**. Le menu clinique **Pharmacie** propose **Médicaments et stock**, accessible à l’administrateur clinique et aux utilisateurs autorisés (rôles Magasinier ou Dépôt) : catalogue, archivage, achats, sorties, retours, transferts pharmacie/dépôt, inventaires, historiques et taux. Le stock partagé existant est conservé. Migration : `npm run db:medicine-stock` ; tests isolés : `npm run test:medicine-stock`. Voir [l’analyse des tables et les règles de gestion](docs/medicine-stock.md).

Les **Approvisionnements** et **Transferts** s’enregistrent en panier atomique, avec fournisseur/N° Appro et prix d’achat facultatif. Un prix nul ou absent conserve `tproduit.pua`. L’admin configure ses dépôts et ses pharmacies, puis affecte explicitement le stock historique par transfert. Les livraisons utilisent la pharmacie choisie. Les dates d’expiration sont conservées par ligne d’approvisionnement, sans gestion de consommation par lot.
