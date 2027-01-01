# Contact du site public

La section Contact affiche le numéro +243 897 438 564 et un formulaire nom, e-mail et message. Le lien téléphonique lance l’application d’appel du visiteur.

Les nouveaux messages sont d’abord conservés dans `public_contact_messages`, puis une notification est transmise par le SMTP existant. `CONTACT_TO` permet de choisir la boîte destinataire ; si cette variable est absente, `MAIL_FROM` est utilisé. L’adresse du visiteur est placée dans Reply-To, jamais dans From. Aucun message n’est envoyé automatiquement au visiteur.

Le serveur limite les demandes à cinq par heure et par adresse IP. Les champs sont validés et le contenu HTML est échappé. Un champ invisible filtre les robots simples. Une panne SMTP ne perd pas le message : l’utilisateur reçoit une confirmation d’enregistrement, et l’administration voit l’état de la notification.

Le menu super administrateur « Messages publics » offre recherche, filtres Nouveau/Lu/Répondu/Archivé, lecture et historique des réponses. Les réponses sont envoyées depuis `MAIL_FROM` au visiteur et enregistrées dans `public_contact_replies` avec l’auteur et l’état SMTP. Un résultat SMTP incertain ne doit pas être assimilé à un échec certain : vérifier la messagerie avant tout nouvel envoi.

Les clés uniques conservées pendant les nouvelles tentatives empêchent de dupliquer une soumission ou de renvoyer une même réponse après perte de sa réponse HTTP. Une réponse déjà en cours ou incertaine n’est jamais rejouée automatiquement. Les clés et le texte saisi restent en mémoire dans l’onglet, sans stockage persistant dans le navigateur.

Les tables sont créées au démarrage et par `db:setup`, sans modifier le support clinique existant. Ce centre reçoit les nouveaux contacts envoyés par le formulaire ; il ne synchronise pas la boîte IMAP. Les messages envoyés avant cette évolution restent uniquement dans la messagerie et ne sont pas importés automatiquement.

Vérification : `npm run build:server`, puis `node scripts/test-public-contact.mjs`. Le test utilise une base temporaire MySQL et un transport SMTP simulé, sans envoi externe. Fournir les variables MySQL d’un environnement de test autorisé à créer et supprimer la base temporaire.
