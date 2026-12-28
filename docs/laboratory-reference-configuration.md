# Références du laboratoire

## Inventaire et travail réalisé

La base locale contenait 176 lignes dans `examenlabo` et 15 lignes dans `examenvaleur`, avec des textes de test sans unité ni méthode. La colonne `valnormal` était limitée à 30 caractères en latin1.

La migration `npm run db:lab-references` conserve les 15 valeurs initiales dans `examenvaleur_backup`, conserve leurs lignes sous le statut `legacy_unverified`, étend le texte en Unicode et crée un brouillon global par examen. Elle n’écrase pas les adaptations locales. Une nouvelle exécution ne duplique pas les fiches. La migration générale appelle également cette initialisation.

Les vues Consultation et Résultats ne présentent plus les textes non vérifiés comme des valeurs normales : seules des références explicitement validées et propres à la clinique sont éligibles à l’affichage. Aucun profil n’est activé par la migration ou par le formulaire de configuration. Les descriptions de résultats existantes ne sont pas modifiées.

## Écran et champs

Accès : **Résultats des examens → Configurer les références des examens**, pour les comptes disposant de `examResults.update`. Lecture API limitée à `examResults.read` avec session clinique active. Les brouillons locaux sont propres à la clinique ; les propositions globales sont copiées en brouillon local lors de leur configuration.

Chaque fiche peut préciser le paramètre/analyte, le type (intervalle, limite décisionnelle, qualitatif, panel, descriptif, cible thérapeutique), le texte attendu, l’unité, les bornes, le prélèvement, la méthode et le réactif, l’appareil, la population, le sexe applicable, les âges en jours, la grossesse et le contexte hormonal, les seuils critiques, une source HTTPS et les notes de précaution. Ajouter un paramètre permet de décomposer un panel. Les unités et conditions restent obligatoires à établir avant une utilisation clinique, même si un brouillon incomplet peut être sauvegardé.

La modification produit une nouvelle version de brouillon, avec journalisation de la clinique, de l’utilisateur, de la version et de l’identifiant précédent. Une référence validée existante n’est pas écrasée par un brouillon. Un conflit de version est refusé. Le formulaire ne comporte pas de commande d’activation clinique. L’enrichissement décrit dans laboratory-method-library.md ajoute une revue documentaire par le rôle Responsable laboratoire, avec statut reviewed distinct de validated.

## Propositions documentées

Les propositions ci-dessous sont des références externes, **pas les références validées de votre laboratoire** :

| Examen | Proposition | Source et contexte |
|---|---|---|
| Lipase | 13–60 U/L | Mayo LPS, sérum, méthode colorimétrique enzymatique : https://www.mayocliniclabs.com/test-catalog/overview/8328 |
| Acide folique | ≥ 4,0 µg/L | Mayo FB12, sérum ; limite d’interprétation : https://www.mayocliniclabs.com/test-catalog/overview/9156 |
| Vitamine B12 | 180–914 ng/L | Mayo FB12, sérum : même source |
| Sodium | 135–145 mmol/L | Exemple OMS, adultes, sérum : https://extranet.who.int/lqsi/node/97 |
| Potassium | 3,6–5,2 mmol/L | Référence indicative Mayo, sérum : https://www.mayoclinic.org/symptoms/hyperkalemia/basics/causes/sym-20050776 |

Ces données ne sont pas extrapolées aux enfants, à la grossesse, à d’autres prélèvements ou à d’autres méthodes. Les documents ASCP de préparation aux examens ont été consultés mais **non utilisés** pour la configuration clinique, car ils indiquent explicitement que leurs intervalles composites ne sont pas destinés aux applications cliniques.

Lors de la préconfiguration initiale, 171 examens restaient à documenter. La bibliothèque complémentaire décrite dans laboratory-method-library.md enrichit ensuite les examens pour lesquels des profils de méthodes ont été vérifiés, sans nombres inventés. Cela inclut des panels, tests qualitatifs, concentrations cibles dépendantes du traitement, immunodosages et libellés insuffisants. `suline`, `Acide hydro` et `CTTTT` nécessitent une identification ; aucune correction automatique par ressemblance n’est effectuée. « LCR – liquide d’épanchement » ne permet pas d’appliquer un même intervalle à tous les liquides. Un résultat attendu « négatif » n’est pas une règle automatique de diagnostic pour toutes les sérologies.

## Validation nécessaire avant usage

Le responsable du laboratoire doit documenter le test exact, l’appareil/réactif, la méthode, le prélèvement, l’unité, les partitions démographiques et l’intervalle établi ou vérifié localement. Une notice fabricant, un compte rendu du laboratoire partenaire ou son manuel validé permet de compléter ces informations. Prévoir les champs ne permet pas de connaître ces éléments à la place du laboratoire.

La revue documentaire, l’activation explicite et la sélection selon le contexte patient sont maintenant disponibles : voir laboratory-reference-activation.md. Il ne faut pas passer des lignes en statut `validated` par simple modification SQL pour contourner cette étape : les profils doivent d’abord être vérifiés, et les règles de sélection par contexte doivent être définies avant toute interprétation automatique. Ce travail ne crée aucune règle de diagnostic, aucun seuil critique automatique, ni conversion d’unités implicite.

L’OMS attribue au laboratoire la responsabilité de fournir des références adaptées à sa population et à ses méthodes : https://extranet.who.int/lqsi/node/97. Les limites ne sont pas universelles : https://www.medlineplus.gov/lab-tests/how-to-understand-your-lab-results/.

## Vérification

`npm run test:lab-references` utilise une base temporaire et vérifie la sauvegarde, l’idempotence, l’Unicode, les sources, les libellés ambigus, l’absence d’activation, la conservation des validations locales, les droits d’écriture, l’isolation entre cliniques et les conflits de version. `npm run build` vérifie le client et le serveur.
