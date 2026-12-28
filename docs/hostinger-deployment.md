# Déploiement de Hospelyvia sur Hostinger

Site cible : **https://hospelyvia.chlagrace-fogra.com**. Dépôt : **HorlyMBUMBA/hospelyvia**.

Le projet contient une interface React/Vite et une API Express/MySQL. Un déploiement Vite statique seul affiche l’accueil mais ne rend pas les routes `/api/*` disponibles. Le contrôle public initial du site a répondu HTTP 200 à `/` et HTTP 404 à `/api/health`.

## Réglages du déploiement GitHub

Dans les paramètres de déploiement de ce site, utiliser une application Node.js avec :

| Paramètre | Valeur |
| --- | --- |
| Framework | **Express**, pas Vite statique |
| Runtime | Node.js |
| Version Node.js | **24.x** ; le projet accepte aussi 22.12 ou supérieur dans la branche 22 |
| Gestionnaire | npm |
| Répertoire racine | `.` |
| Commande de compilation | `npm run build` |
| Fichier d’entrée | **`server.js`** à la racine |
| Commande de démarrage, si demandée | `npm start` |
| Dossier de sortie, si ce champ est demandé | racine `.` ; ne pas limiter l’application serveur à `dist` |

La compilation installe et utilise les dépendances de développement, dont TypeScript et Vite. Ne pas configurer `npm ci --omit=dev` avant la compilation. Les fichiers générés `dist` et `dist-server` ne sont pas versionnés : Hostinger les construit depuis GitHub. `server.js` démarre l’API compilée ; Express sert également `dist` et les chemins de navigation de l’interface sur le même domaine.

Les paramètres du fournisseur peuvent évoluer : [guide Hostinger Node.js](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/), [diagnostic des builds](https://www.hostinger.com/support/fix-failed-to-build-application-error-hostinger-node-js/).

## Variables côté serveur

Utiliser `.env.hostinger.example` comme liste de noms, sans publier les valeurs privées :

```dotenv
NODE_ENV=production
PORT=3000
HOST=0.0.0.0
TRUST_PROXY=1
APP_BASE_URL=https://hospelyvia.chlagrace-fogra.com
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=nom_complet_de_la_base_hostinger
DB_USER=utilisateur_mysql_hostinger
DB_PASSWORD=mot_de_passe_prive
JWT_SECRET=nouvelle_cle_privee_aleatoire
```

Les cinq variables historiques `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD` restent compatibles. Elles ont priorité sur les variables `DB_*`. Ne pas conserver deux familles contradictoires, ni des anciennes variables `MYSQL_*` vides qui masqueraient les nouvelles. Une URL `DATABASE_URL=mysql://...` est également acceptée, après les variables explicites. Ne pas recopier des valeurs masquées `********` depuis hPanel.

La connexion interne Hostinger utilise `127.0.0.1`, pas le nom de serveur MySQL distant : [connexion MySQL pour Node.js](https://www.hostinger.com/support/connecting-a-hostinger-mysql-database-to-a-node-js-application/). `TRUST_PROXY=1` correspond au relais HTTPS devant Express ; il préserve les adresses clients utiles aux limites de connexion. Les cookies de session restent sécurisés en production. Le port fourni par l’environnement est respecté, avec 3000 par défaut en production.

Les invitations demandent aussi les valeurs SMTP privées et `MAIL_FROM`. Le fichier d’exemple les laisse vides. Aucun compte super administrateur n’est créé automatiquement : ses identifiants restent en base de données.

## Base de données

Créer ou sélectionner la base MySQL et son utilisateur dans Hostinger avant de démarrer l’API. L’application refuse un démarrage en production sans nom de base et d’utilisateur configurés. Elle vérifie la présence de `clinics` avant d’écouter ; une base vide ou incorrecte doit être préparée avant de considérer l’API opérationnelle.

Les tables et données métier historiques nécessaires doivent être présentes dans cette base. Une copie de données patients vers l’hébergement n’est pas effectuée automatiquement par ces correctifs. Les migrations existantes restent une opération distincte à effectuer sur la bonne base, après sauvegarde et validation du périmètre.

Après compilation, `npm run db:setup:compiled` exécute le programme de configuration avec les variables du serveur. Les fichiers SQL nécessaires sont copiés dans `dist-server/server`. L’initialisation sélectionne la base configurée et retire du schéma les directives historiques `CREATE DATABASE eclinic_db` / `USE eclinic_db`. En production elle ne tente pas de créer une autre base : elle respecte les bases précréées et préfixées par Hostinger. Cette commande n’est déclenchée automatiquement ni au démarrage ni à chaque déploiement.

## Secrets déjà versionnés

L’ancien `.env.example` contenait des valeurs sensibles. Le correctif les retire des exemples actuels ; il ne supprime pas les anciennes versions du dépôt. Renouveler les secrets MySQL, SMTP et JWT concernés et mettre à jour les variables des services qui les utilisent avant la mise en production. Ne pas réutiliser les valeurs publiées. Les fichiers `.env` réels restent exclus de Git. Aucune rotation de mot de passe, réécriture d’historique Git ou révocation de sessions n’est effectuée automatiquement par ce correctif.

## Vérifications

`npm run test:deployment` compile puis démarre réellement `server.js` en production sur un port de test avec une base isolée et les seules variables `DB_*`. Il vérifie l’accueil, les ressources compilées, la navigation de l’interface, `/api/health`, les routes API inconnues en JSON, le refus des fichiers privés et la sélection d’une base préfixée sans commande `CREATE DATABASE` en production.

Après un déploiement autorisé sur Hostinger :

1. L’accueil doit afficher Hospelyvia.
2. `https://hospelyvia.chlagrace-fogra.com/api/health` doit répondre `{"status":"ok"}`.
3. Une route authentifiée sans session doit renvoyer 401, et non une page HTML ou une erreur 404.
4. Vérifier les journaux d’exécution, puis la connexion et les modules nécessaires avec un compte autorisé.

Une réponse 200 de l’accueil seule ne valide pas le déploiement de l’API ni la présence de toutes les tables métier. Aucun remplacement du site en ligne n’est effectué sans validation du déploiement cible.
