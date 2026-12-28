# Validation, activation et application des références

Le rôle **Responsable laboratoire** peut configurer un brouillon local, le valider après revue, puis l’activer explicitement dans **Résultats des examens → Configurer les références des examens**. Les propositions globales restent non activables directement : il faut les adapter à la clinique. Aucun profil n’est activé par la migration.

## Conditions et conflits

Le contexte clinique structuré doit être défini : général, non enceinte ou grossesse. La configuration requiert également des limites d’âge, ou une confirmation explicite d’applicabilité à tous les âges ; les deux ne peuvent pas être combinées. Le sexe est masculin, féminin ou tous. Les champs de méthode, appareil, réactif, prélèvement, unité, population, source et version documentaire doivent être complétés pour la validation.

L’activation s’effectue seulement depuis le statut `reviewed`, avec confirmation, rôle autorisé, clinique propriétaire et version attendue. Elle crée le statut `validated`. La désactivation revient à `reviewed` et empêche les nouvelles applications tout en conservant les résultats historiques.

Pour un même examen/paramètre, méthode, appareil, réactif, prélèvement et unité, deux profils actifs ne peuvent pas avoir des domaines de sexe/contexte/âge qui se recouvrent. Un profil « tous sexes » chevauche les profils masculins et féminins ; un contexte général chevauche les contextes spécifiques. Les domaines d’âge d’unités différentes sont traités conservativement comme pouvant se chevaucher : harmoniser les unités pour démontrer leur séparation. Des méthodes ou appareils différents restent des profils distincts, sans choix arbitraire entre eux.

Les étapes sont journalisées avec utilisateur, référence, date et version. La version attendue et un verrou de contrôle commun protègent les activations concurrentes et la sélection lors d’un enregistrement de résultat. Le rôle n’est attribué automatiquement à aucun compte.

## Sélection à la saisie d’un résultat

Les profils proposés dans le résultat sont uniquement ceux de la clinique et de l’examen correspondant, actifs et compatibles avec le sexe et l’âge du patient **à la date du résultat**. Le sexe inconnu ne correspond pas à une référence spécifique masculine/féminine. Une date de naissance absente ne permet pas d’utiliser une tranche d’âge ; seuls les profils explicitement vérifiés pour tous les âges peuvent s’appliquer dans ce cas. Une date de naissance future ou invalide est refusée.

Les mois et années sont calendaires, sans conversion approximative en jours. L’anniversaire mensuel ou annuel est ramené au dernier jour du mois si le jour de naissance n’existe pas dans le mois d’évaluation (31 janvier → dernier jour de février ; 29 février → 28 février d’une année non bissextile). Les nouvelles bornes maximales sont exclues ; les anciens maxima en jours restent inclusifs.

Le laboratoire choisit explicitement le profil correspondant à la méthode, à l’appareil, au réactif, au prélèvement et à l’unité réellement utilisés. Pour un panel, un seul profil par paramètre peut être sélectionné. Aucun appareil n’est déduit du sexe ou de l’âge, et aucune unité n’est convertie automatiquement. Le contexte de grossesse doit être indiqué lorsqu’un profil le requiert. En l’absence de profil, le résultat peut continuer à être enregistré sans référence plutôt que recevoir un intervalle inapplicable.

## Conservation historique

`lab_result_reference_snapshots` conserve le texte et les profils complets utilisés, leurs versions, la date d’évaluation, le contexte et l’utilisateur. L’instantané est écrit dans la même transaction que le résultat. Les écrans de résultats et de consultation lisent ce texte conservé ; ils ne concatènent plus toutes les références actives du catalogue sans tenir compte du patient ou de la méthode.

Une modification ou désactivation ultérieure du profil ne change pas les anciens comptes rendus. À la modification d’un résultat, l’absence de nouvelle sélection conserve la référence enregistrée si la date reste identique. Un changement de date exige une sélection vérifiée à la nouvelle date, ou le choix explicite d’enregistrer sans référence. Toute nouvelle sélection est vérifiée de nouveau côté serveur ; les identifiants d’une autre clinique, d’un autre examen, d’un profil inactif ou incompatible sont refusés. Les changements d’instantané sont journalisés afin de garder leur trace.

Les anciens résultats sans instantané restent sans référence validée rattachée ; aucun intervalle n’est ajouté rétroactivement. Les résultats externes conservent le parcours existant et ne reçoivent pas ces profils internes.

Les mesures numériques saisies par paramètre sont désormais comparées automatiquement aux références retenues : voir [Signalement biologique](laboratory-result-flags.md). Aucun diagnostic n’est posé automatiquement.

## Migration et vérification

`npm run db:lab-references` ajoute le contexte structuré, la confirmation tous âges, la table de contrôle et les instantanés, sans activer de brouillon. `npm run test:lab-references` couvre revue/activation/désactivation, rôles, conflits de versions et chevauchements, sélection par clinique/examen/date/sexe/contexte, bornes calendaires et conservation des instantanés après désactivation. Les tests utilisent des données isolées sans activer de référence dans la base de la clinique.
