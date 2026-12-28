# Signalement biologique dans les résultats et la consultation

Dans **Résultats des examens**, sélectionner les profils actifs correspondant à la méthode et à l’appareil utilisés, puis renseigner les mesures numériques dans les champs propres à chaque paramètre. L’unité affichée est celle de la référence. Le compte rendu libre reste disponible ; il est facultatif lorsque des mesures sont renseignées. Aucun texte libre ni ancien compte rendu n’est analysé pour deviner un nombre.

L’aperçu se met à jour à la saisie ; le serveur refait la comparaison lors de l’enregistrement et conserve le signalement avec les mesures. La consultation affiche ces informations dans **Examens, résultats et prescriptions**, sous chaque examen interne disposant d’un résultat : paramètre, valeur, unité, bornes, méthode, appareil, identifiant et version de la référence.

## Règles

- **Bas** : valeur strictement inférieure à la borne basse.
- **Normal — dans l’intervalle** : valeur comprise entre les deux bornes, incluses.
- **Élevé** : valeur strictement supérieure à la borne haute.
- **Non interprétable automatiquement** : mesure absente ou non numérique exacte, unité différente, référence qualitative, seuil décisionnel ou intervalle incomplet. Une mesure « < 5 » n’est pas remplacée par 5. Les anciens résultats sans mesures structurées restent non interprétés automatiquement.

Seuls les profils de type `interval` possédant deux bornes numériques ordonnées sont classés. Les seuils décisionnels ne deviennent pas des intervalles normaux. Les unités ne sont jamais converties automatiquement. Les virgules décimales et la notation scientifique sont acceptées ; les comparaisons décimales exactes évitent les arrondis binaires au voisinage des bornes. Les seuils critiques configurés déclenchent un signalement visuel distinct, selon les règles ci-dessous.

## Seuils critiques

Dans **Configurer les références des examens**, le **Responsable laboratoire** peut renseigner un seuil critique bas et/ou haut, dans l’unité du profil. Ils restent facultatifs et ne reçoivent aucune valeur médicale par défaut. Les autres utilisateurs peuvent lire et conserver ces champs mais ne peuvent pas les modifier, y compris par un appel direct à l’API.

Les seuils nécessitent un profil numérique (`interval`, `decision_limit` ou `therapeutic`). Le seuil critique bas doit être strictement inférieur à la borne basse lorsque celle-ci existe, et le haut strictement supérieur à la borne haute lorsque celle-ci existe. Si les deux seuils sont définis, le bas doit être inférieur au haut. Ces règles sont contrôlées à la sauvegarde, à la validation et à l’activation. Toute modification crée un brouillon qui doit être validé puis activé ; un profil actif existant n’est jamais modifié en place. Pour remplacer un profil couvrant les mêmes conditions, désactiver l’ancien avant d’activer le nouveau.

La mesure doit être numérique exacte et son unité identique à celle de la référence. **Valeur ≤ seuil critique bas** déclenche « critique bas » ; **valeur ≥ seuil critique haut** déclenche « critique haut ». L’égalité déclenche donc également l’alerte. Un seuil laissé vide n’est pas évalué. Ce signalement est indépendant du classement bas/normal/élevé : une référence à seuil décisionnel peut fournir une alerte critique sans être classée « normale ».

La bannière rouge, avec texte et rôle d’alerte accessible, s’affiche dans les résultats et dans la consultation. Dès l’ouverture d’un dossier patient, elle apparaît au-dessus des antécédents, même lorsque les détails des examens sont repliés. Cette synthèse se réactualise toutes les 30 secondes et affiche le nom de l’examen, la date/heure, la consultation, le paramètre, la mesure, le seuil, la méthode et l’appareil. Les résultats historiques sont explicitement présentés comme tels ; une alerte affichée n’est pas une preuve d’absence ou d’existence de prise en charge. Une erreur de chargement est signalée, sans effacer silencieusement les alertes déjà affichées.

Les seuils, le sens du dépassement et les versions sont conservés dans les signalements et dans l’instantané complet des références. Une modification ultérieure ne requalifie pas les anciens résultats. Les anciens signalements dépourvus de ces champs restent sans alerte critique ; pour appliquer un nouveau profil à un résultat existant, le laboratoire doit le sélectionner et enregistrer de nouveau les mesures. Cette version ajoute une alerte visuelle ; elle n’envoie pas de notification externe. La confirmation de prise en charge par le médecin est décrite dans [Suivi des prises en charge](laboratory-critical-care.md). La communication suit le protocole local, dont les seuils doivent être définis et validés par le laboratoire. Voir [ADLM — gestion des résultats critiques](https://myadlm.org/cln/articles/2019/april/to-repeat-or-not-to-repeat-the-great-critical-result-debate).

Les contrôles d’âge à la date du résultat, de sexe, de contexte, d’examen, de clinique, d’activation et de version s’appliquent avant tout nouvel enregistrement de mesures. Une référence désactivée reste visible dans les anciens résultats ; elle ne peut pas servir à enregistrer de nouvelles mesures. Pour modifier ces dernières, reprendre ou sélectionner les profils encore actifs. Les changements de référence effacent les anciens signalements et les recalculent à partir des nouvelles mesures ; les changements du seul texte conservent les mesures et signalements structurés.

## Conservation et accès

`lab_result_assessments` conserve les valeurs, unités, bornes, statuts et identifiants/versions des références, dans la même transaction que le résultat et son instantané de références. Chaque modification est journalisée avec la clinique, l’examen et l’auteur. Les droits existants de saisie des résultats et de lecture de consultation sont conservés. Aucune donnée patient n’est transmise à un service externe.

## Portée clinique et vérification

Le signalement aide à lire un résultat, sans décider d’une maladie ou d’un traitement. L’interface invite à le confronter au contexte clinique : un résultat hors intervalle ne suffit pas à poser un diagnostic et un résultat dans l’intervalle n’exclut pas une maladie. Voir [MedlinePlus — comprendre les résultats biologiques](https://www.medlineplus.gov/lab-tests/how-to-understand-your-lab-results/).

`npm run db:lab-references` ajoute la table sans modifier les résultats existants ni activer de références. `npm run test:lab-references` vérifie les trois statuts, les bornes inclusives, les décimales exactes, les unités, les profils incomplets/qualitatifs, l’isolation entre cliniques et la conservation après désactivation. Il vérifie également les seuils critiques bas/hauts, l’égalité, les seuils facultatifs et nuls, le refus de modification sans rôle autorisé, la lecture des alertes par patient et leur conservation historique. L’aperçu a été vérifié dans le navigateur avec des données de démonstration : bas, normal, élevé, bannière critique et champs de configuration.
