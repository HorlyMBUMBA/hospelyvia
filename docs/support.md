# Support Hospelyvia

Le bouton « Contacter le support » ouvre les demandes de l’utilisateur connecté. Chaque utilisateur voit uniquement ses propres demandes dans sa clinique. Le menu « Support » du super administrateur affiche les demandes des cliniques et permet de répondre ou modifier leur statut.

Une demande comporte un sujet, une priorité normale ou urgente et une description. Les messages sont conservés en base dans `support_tickets` et `support_messages`. Une réponse du support passe la demande en cours ; une réponse de l’utilisateur la rouvre. Le support peut la marquer résolue. Actualiser permet de récupérer les nouveaux échanges ; aucune notification par courriel ni délai de réponse automatique n’est annoncé.

La migration est intégrée au setup général. Pour une base existante : `npm run build:server`, puis `node dist-server/server/setup-support.js`. Ce script est idempotent et a été exécuté sur la base locale.

Vérification : `npm run build:server`, puis `node scripts/test-support.mjs`. Le test utilise une base temporaire supprimée à la fin et vérifie la création, les réponses, les statuts et l’isolation entre utilisateurs et cliniques. L’accès exige une session clinique active selon les règles existantes de connexion et d’abonnement.

Les nouvelles demandes proposent une adresse e-mail et un numéro de téléphone facultatifs. Ces coordonnées sont validées, enregistrées avec la demande et affichées dans son détail pour son auteur et le super administrateur. Les anciennes demandes restent consultables sans coordonnées.
