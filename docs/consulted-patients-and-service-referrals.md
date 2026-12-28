# Patients consultés et orientations interservices

Dans **Consultation**, l’onglet **Patients consultés** complète les onglets d’attente et de rendez-vous passés. Il affiche une ligne par consultation enregistrée, avec ou sans rendez-vous, triée par date, heure puis identifiant décroissants. La période reste celle du filtre de la page. La liste propose une recherche par patient, numéro de dossier ou diagnostic, un filtre par service autorisé et une pagination de 25 consultations. Elle s’actualise toutes les 30 secondes et après une action enregistrée.

Chaque ligne affiche le patient, son âge/sexe, le numéro de dossier, la date/heure, le médecin/service, un résumé du motif et du diagnostic, ainsi que les résultats disponibles et ceux en attente. La disponibilité repose sur un résultat textuel non vide ou un compte rendu externe reçu, pas sur le seul statut « réalisé ». Les compteurs sont masqués sans droit de lecture des résultats.

## Actions

- **Prescrire** ouvre le formulaire d’ordonnance existant sur cette consultation.
- **Recommander un examen** ouvre le formulaire existant de demande d’examens.
- **Voir les résultats** ouvre les examens et résultats de cette consultation, en lecture, avec les références, signalements et prises en charge critiques existants. Une mention distingue les résultats disponibles des résultats attendus.
- **Autre service** ouvre la création d’une orientation et l’historique des orientations de cette consultation.

Les fenêtres utilisent le patient et l’identifiant de consultation de la ligne ; elles ne reprennent pas arbitrairement la dernière consultation du patient. La fermeture est bloquée pendant un enregistrement en cours. Les parcours habituels d’ordonnance, de recommandations et de délivrance restent ceux des modules existants.

## Droits

La liste requiert le droit de lecture de consultation et un médecin lié. Elle inclut les consultations propres au médecin, de sa spécialité et de ses services supplémentaires autorisés. La lecture des soins liés a été harmonisée sur ce même périmètre pour que le bouton de résultats fonctionne sur les services autorisés.

La création de prescriptions et de recommandations conserve ses contrôles existants : permission correspondante et consultation rédigée par le médecin connecté. Les boutons sont désactivés sur les consultations d’un autre auteur ; l’accès à un service n’accorde pas de droit d’écriture sur ses actes. L’orientation est une nouvelle action liée à une consultation accessible et requiert **Consultation → Modifier**. Elle n’accorde pas de droit général de création/modification des rendez-vous.

Les routes et les requêtes restent limitées à la clinique. Les réponses contenant des données patient sont privées et non stockables. Aucun message n’est envoyé à un service externe.

## Orientation réelle

Le médecin choisit un autre service, un médecin actif lié à un compte de sa clinique, une date à partir d’aujourd’hui, une heure et un motif. Les destinations proposées correspondent au service principal du médecin destinataire, afin que le rendez-vous apparaisse correctement dans sa file existante.

L’enregistrement crée un rendez-vous **scheduled / en attente** pour le même patient et une ligne dans `consultation_service_referrals`, liée à la consultation d’origine. Le service/médecin destinataires, le motif, l’auteur, la date d’enregistrement et l’identifiant de rendez-vous sont conservés. La consultation source, son auteur, ses diagnostics, prescriptions et rendez-vous d’origine ne sont pas modifiés. L’orientation seule ne crée ni nouvelle consultation ni facture.

La transaction vérifie l’accès au patient, la destination, les comptes actifs, les créneaux du patient et du médecin, et l’absence d’orientation encore en attente vers ce service depuis la même consultation. Une clé de demande évite qu’un double envoi crée deux rendez-vous. Une même clé avec un autre contenu est refusée. Les orientations terminées ou annulées restent dans l’historique ; leur statut suit celui du rendez-vous correspondant.

## Installation et vérification

`npm run db:consultation-referrals` crée la table de façon idempotente ; la configuration générale de la base inclut cette étape. Aucune orientation patient n’est créée par la migration.

`npm run test:consulted-patients` vérifie le tri, les consultations directes, les filtres et la pagination, les résultats disponibles, la confidentialité des compteurs, le périmètre des services et cliniques, les destinations, les conflits de créneau, les doublons et envois simultanés, l’historique et la conservation de la consultation d’origine. Les tests des diagnostics structurés passent également. Le tableau, l’ouverture des résultats sur la bonne ligne et le formulaire d’orientation ont été vérifiés dans le navigateur avec des données de démonstration uniquement.
