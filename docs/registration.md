# Activation des nouvelles cliniques

- Évaluation : compte en attente, e-mail HTML et texte avec lien valable 24 heures, confirmation explicite puis démarrage des 30 jours gratuits. Le renvoi remplace le lien précédent et est limité à une demande par minute.
- Standard et Professionnel : compte en attente sans lien d’autoactivation. Le super administrateur configure un abonnement actif correspondant à l’offre demandée, puis valide la clinique.
- Les comptes existants restent inchangés. La table `clinic_registrations` est créée automatiquement au démarrage du serveur et par `db:setup`. Le compte MySQL doit disposer du droit de création de table.

## Envoi des e-mails

Configurer `APP_BASE_URL` avec l’adresse HTTPS publique, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, les identifiants `SMTP_USER` / `SMTP_PASSWORD` si requis et `MAIL_FROM`. Utiliser un expéditeur autorisé par le fournisseur SMTP ; configurer SPF et DKIM selon ce fournisseur. Aucun secret n’est inclus dans le code.

En cas d’échec SMTP, l’inscription est conservée et la page indique que le message n’a pas été envoyé. L’utilisateur peut demander un renvoi après résolution du problème. Un envoi accepté par SMTP ne garantit pas la réception : vérifier aussi les indésirables.

Les pages de confirmation et de réussite sont exclues de l’indexation et du cache. Le jeton aléatoire figure dans le fragment du lien, son empreinte seule est enregistrée en base. Ouvrir le lien ne suffit pas à activer le compte.

## Vérification

`npm run test:registrations` utilise une base temporaire et un serveur SMTP local, sans envoyer d’e-mail externe. Fournir les variables MySQL d’un environnement de test autorisé à créer et supprimer cette base. Le test couvre expiration, renvoi, confirmations concurrentes, connexion et approbation administrative.
