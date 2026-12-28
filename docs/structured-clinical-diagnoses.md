# Diagnostics structurés et statistiques

## Parcours du médecin

Dans **Consultation → Diagnostics structurés**, la section compacte est placée après **Enregistrer la consultation**. Elle est rattachée automatiquement à la consultation qui vient d’être enregistrée ou au rendez-vous réalisé ouvert dans le dossier. Une consultation directe non enregistrée ne reprend jamais la dernière consultation historique. Le médecin renseigne le diagnostic dans un champ avec propositions, son statut **Suspecté**, **Confirmé** ou **Écarté** et une justification. Il n’y a plus de sélecteur de consultation ni de champ de date. Le serveur impose la date de la consultation, même si un ancien client transmet une autre date. Chaque enregistrement exige l’attestation explicite du médecin. Les résultats biologiques facultatifs et les détails sont repliables. Sans résultat lié, le fondement est clinique ; la sélection de résultats ajoute un appui biologique. La consultation active filtre également les fiches affichées, pour éviter de modifier un diagnostic d’une autre visite.

Les valeurs anormales et critiques ne décident jamais d’un diagnostic. Un résultat fait partie de l’évaluation du médecin, avec le contexte clinique : voir [MedlinePlus — démarche diagnostique](https://medlineplus.gov/lab-tests/differential-diagnosis/). Les statuts peuvent être réévalués dans les trois sens, avec une nouvelle justification et une nouvelle validation. L’identité du médecin provient du compte connecté, sans champ permettant d’usurper son nom.

Le catalogue de départ contient huit libellés locaux : paludisme, diabètes de type 1 et 2, infection à VIH, choléra, hypertension artérielle, anémie et infection respiratoire. Il peut être complété par un médecin autorisé. Ce catalogue ne constitue pas un codage CIM : les codes facultatifs saisis sont internes. Les libellés de base ne posent aucun diagnostic sur les patients et n’appliquent aucun protocole médical.

## Rattachement aux résultats et historique

Les résultats disponibles sont ceux du même patient et de la même clinique, y compris ceux d’une consultation antérieure et les comptes rendus externes déjà reçus. Un examen sans résultat ne peut pas être sélectionné. La date de rattachement reste toujours celle de la consultation. Un résultat obtenu après la consultation peut être lié lors d’une réévaluation ultérieure, sans antidater la validation médicale : l’horodatage réel de validation est conservé séparément. Les résultats datés dans le futur sont refusés.

Chaque version conserve une copie des résultats utilisés, leur date/heure, leur révision, leurs mesures numériques structurées avec repères biologiques, leurs références et une empreinte d’intégrité. Les mesures sont lisibles même lorsque le compte rendu libre renvoie au tableau structuré. L’interface conserve le jeton du résultat sélectionné ; le serveur le vérifie au moment de la validation. Une modification entre lecture et enregistrement bloque la validation et demande une relecture. Les anciennes copies restent dans **Historique des validations**. Si le laboratoire corrige un résultat après validation, le diagnostic affiche que le résultat lié a changé ; son statut médical n’est pas modifié automatiquement. Le médecin doit réévaluer et resélectionner le résultat après relecture.

Un diagnostic est unique pour un libellé et une consultation dans une clinique. Une correction de libellé passe par l’écartement du diagnostic incorrect et la création du diagnostic approprié. Les visites différentes peuvent documenter le même diagnostic ; le système n’en déduit pas automatiquement des épisodes de maladie distincts.

## Statistiques et sens des chiffres

Accès : **Consultation Rapport → Statistiques des diagnostics structurés**. Les filtres sont la période de consultation (dates incluses), le statut, le diagnostic, le sexe et la tranche d’âge. Le filtre initial retient les diagnostics confirmés. L’âge est calculé en années révolues à la date de la consultation ; les groupes sont 0–4, 5–14, 15–24, 25–44, 45–64, 65 ans et plus, et âge inconnu. Sexe et âge sont conservés à chaque validation, afin qu’une modification ultérieure de la fiche patient ne réécrive pas les chiffres historiques. Les informations manquantes ou incohérentes restent dans les catégories inconnues.

Le rapport utilise le statut actuellement validé de chaque diagnostic rattaché aux consultations dont la date est comprise dans la période. Une confirmation biologique enregistrée ultérieurement met donc à jour le statut du diagnostic de cette consultation dans le rapport. La période n’est pas celle de la validation et le rapport ne prétend pas reconstruire les connaissances médicales disponibles à une ancienne date ; les versions et horodatages réels restent consultables dans l’historique.

- **Diagnostics par consultation** : nombre de fiches diagnostiques retenues, pas nombre total de changements de statut.
- **Patients uniques** : un patient n’est compté qu’une fois dans chaque ligne ou total correspondant, même avec plusieurs consultations.
- **Dénominateur** : patients uniques ayant au moins un diagnostic structuré rattaché à une consultation de la période, après les filtres sexe et âge, tous diagnostics et statuts confondus.
- **Part des patients documentés** : patients uniques répondant aux filtres diagnostic/statut divisés par ce dénominateur. Un dénominateur nul affiche « — ».

Les catégories peuvent se recouvrir : une personne peut avoir plusieurs diagnostics, statuts ou groupes démographiques documentés. Les pourcentages ne s’additionnent pas et ne sont pas des mesures de prévalence dans la population générale. Les textes libres historiques restent exclus ; ils ne sont pas interprétés ni convertis automatiquement. Les données de décès ou d’accouchement ne sont pas déduites de ces textes.

## Protection de l’existant et des accès

Les nouvelles tables sont `clinical_diagnosis_catalogue`, `clinical_diagnoses` et `clinical_diagnosis_events`. Le champ historique `consultation.Diagnostic`, les consultations, les prescriptions, la facturation et les références du laboratoire gardent leur parcours. Aucun résultat ni diagnostic réel n’est modifié par la migration.

La lecture clinique exige le droit de consultation et un médecin lié ; l’écriture exige aussi **Consultation → Modifier** et une consultation du médecin, de sa spécialité ou de ses services autorisés. Le médecin est vérifié dans le lien compte/clinique/médecin. Les statistiques requièrent **Consultation Rapport → Lire**, sans obligation de lien médecin pour les administrateurs habilités. Les réponses sont limitées à la clinique et marquées privées/non stockables. Le rapport ne retourne ni identifiants ni noms de patients. Aucune donnée patient n’est envoyée à un service externe.

Les sauvegardes et événements sont transactionnels. Les versions attendues et contraintes d’unicité bloquent les écrasements simultanés et doublons. Les événements conservent auteur, heure réelle de validation, date clinique, statut, justification, résultats et données démographiques de chaque version. Aucun endpoint de suppression des versions médicales n’est ajouté.

## Installation et vérification

`npm run db:clinical-diagnoses` crée les tables et le catalogue initial de façon idempotente. La configuration générale de la base inclut cette migration. `npm run test:clinical-diagnoses` utilise une base isolée et vérifie les statuts, la validation, les droits et services, les autres cliniques/patients, les versions de résultats, les historiques, la concurrence, les statistiques temporelles, le dédoublonnage et la préservation du texte libre. Les tests existants du laboratoire et des prises en charge critiques passent également. Dans le navigateur, une réévaluation avec résultat lié et les tableaux statistiques ont été vérifiés avec des données fictives uniquement.
