# Contact du site public

La section Contact affiche le numéro +243 897 438 564 et un formulaire nom, e-mail et message. Le lien téléphonique lance l’application d’appel du visiteur.

Les messages sont transmis par le service SMTP existant. `CONTACT_TO` permet de choisir la boîte destinataire ; si cette variable est absente, `MAIL_FROM` est utilisé. L’adresse du visiteur est placée dans Reply-To, jamais dans From. Aucun message n’est envoyé automatiquement au visiteur.

Le serveur limite les demandes à cinq par heure et par adresse IP. Les champs sont validés et le contenu HTML est échappé. Un champ invisible filtre les robots simples. Une panne SMTP renvoie une erreur sans annoncer un envoi réussi ; la saisie reste dans le formulaire.

Vérification : `npm run build:server`, puis `node scripts/test-public-contact.mjs`. Ce test utilise un transport de messagerie simulé et n’envoie pas d’e-mail externe.
