# Confirmation médicale des résultats critiques

Dans **Consultation**, le bloc **Résultats critiques — suivi de prise en charge** distingue **À traiter**, **Prises en charge** et **Toutes**, avec leurs compteurs. Le filtre initial affiche les alertes à traiter. Les alertes non confirmées restent rouges ; les confirmations sont vertes et conservent la mesure critique et ses seuils.

Pour chaque paramètre critique, **Confirmer la prise en charge** ouvre un formulaire avec date, heure locale et commentaire obligatoire (5 000 caractères maximum). La date ne peut être ni future ni antérieure au résultat, à la précision de la minute. Le médecin atteste une prise en charge déjà effectuée ; cette action ne modifie pas les mesures biologiques et ne prouve pas leur normalisation. L’identité du médecin est obtenue côté serveur depuis le compte connecté et son médecin lié, et ne peut pas être fournie par le formulaire. L’heure réelle d’enregistrement est conservée séparément de l’heure déclarée de prise en charge.

## Droits et intégrité

La lecture requiert les droits existants de consultation et un compte lié à un médecin. La confirmation requiert en plus **Consultation → Modifier**. Le serveur vérifie la clinique, le patient, l’examen interne, le médecin lié au compte et l’existence d’un signalement critique. Une version périmée, un résultat non critique, un commentaire vide et les dates incorrectes sont refusés. La confirmation s’effectue par paramètre ; traiter un paramètre n’acquitte pas les autres.

`lab_critical_care` conserve une confirmation immuable pour chaque combinaison clinique/examen/paramètre/version du résultat : médecin et utilisateur, date/heure déclarées, commentaire, horodatage serveur et copie du signalement critique avec date/heure du résultat. Les événements sont journalisés dans `lab_reference_config_events`. Aucun endpoint ne remplace ou supprime une confirmation. Le verrou transactionnel et la contrainte d’unicité empêchent les doubles confirmations simultanées.

La colonne `lab_result_assessments.revision` distingue la version du résultat de la version du profil de référence. Un nouvel enregistrement explicite des mesures ou des références incrémente cette révision, même si les valeurs restent identiques. Une modification du texte, de la date ou de l’heure du compte rendu sans nouvelles mesures l’incrémente également. Une sauvegarde du seul compte rendu strictement identique conserve la révision. Les confirmations anciennes restent en base et ne s’appliquent pas à une nouvelle révision : si celle-ci reste critique, elle réapparaît **À traiter**. Une désactivation du profil de référence ne retire pas la confirmation d’un ancien résultat.

Les détails des examens dans la consultation et la page des résultats affichent également le statut, le médecin, le commentaire et les dates de la confirmation correspondant à la version affichée. Le bloc de suivi se réactualise toutes les 30 secondes et après confirmation ; une erreur de lecture est affichée sans effacer les données déjà connues. Les filtres et l’état traité ne constituent pas une décision clinique automatique.

## Installation et vérification

`npm run db:lab-references` ajoute la révision et la table de confirmations de façon idempotente. Aucun résultat réel n’est acquitté par la migration. `npm run test:lab-references` couvre les droits, l’isolement par clinique et patient, les dates et commentaires, l’identité obtenue du compte, les doublons, la concurrence, la restitution des confirmations et la réouverture après modification du compte rendu ou des mesures. Le formulaire, le changement des compteurs et l’affichage du médecin/commentaire ont été vérifiés dans le navigateur avec des données de démonstration.
