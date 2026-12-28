# Bibliothèque de méthodes et appareils

## Installation et couverture

`npm run db:lab-references` ajoute une bibliothèque de **17 définitions de profils**, rattachées aux libellés exacts des examens existants. Sur la base locale, elles produisent **25 fiches supplémentaires pour 10 examens** : les paramètres de numération sont proposés dans leur examen individuel et dans l’hémogramme complet. Elles s’ajoutent aux 176 fiches de préconfiguration précédentes ; le total initial après enrichissement est de 201 brouillons, avec 15 textes historiques non vérifiés sauvegardés. Aucun profil n’est activé.

Il s’agit d’une première sélection documentée, pas d’un catalogue exhaustif de toutes les marques, réactifs, méthodes et examens. Les examens sans profil documenté gardent leur fiche à compléter. Aucun appareil n’est déclaré installé dans la clinique par cette importation.

## Provenance

| Famille | Profils disponibles | Source |
|---|---|---|
| Sysmex XN | Hémoglobine, hématocrite, érythrocytes selon sexe ; leucocytes et plaquettes. Population 16–150 ans. La page indique XN-9100 et son tableau XN-9000. | [Michigan Medicine MLabs, tableau 2021](https://mlabs.umich.edu/tests/platelet-count) |
| Siemens Atellica IM | TSH3-UL : adulte, 1–23 mois, 2–12 ans, 13–20 ans. | [Notice fabricant 11202198_EN, rév. 04, mars 2021, pages 8–9](https://doclib.siemens-healthineers.com/rest/v1/view?document-id=784032) |
| Roche cobas e 402 / e 801 | Elecsys TSH, ECLIA. La notice citée documente précisément ces deux modèles. | [Notice fabricant hébergée par l’Université de Cologne, V6.0, juin 2023](https://leistungsverzeichnis.uk-koeln.de/Diagnostik/Parameter/Testkits/Roche/TSH.pdf) |
| Réactif Roche ALT cité par Mayo | ALAT photométrique avec P5P, partitions masculine/féminine à partir d’un an. Le modèle de l’automate n’est pas précisé dans cette source. | [Mayo ALT](https://www.mayocliniclabs.com/api/sitecore/TestCatalog/DownloadTestCatalog?testId=8362) |
| ISE indirecte | Potassium sérique à partir d’un an. Le modèle de module ISE n’est pas précisé par la source. | [Mayo KS](https://www.mayocliniclabs.com/api/sitecore/TestCatalog/DownloadTestCatalog?testId=602352) |
| Roche cobas, modèle non précisé | Glycémie à jeun par hexokinase, profil adulte proposé. Pas de rattachement à « Glucose » urinaire, HGPO ou glycémie aléatoire. | [Bronson GLUC/LAB82](https://bronsonlab.testcatalog.org/show/GLUC-or-LAB82) |

Les plages de mesure analytique, valeurs de matériaux de contrôle et seuils diagnostiques trouvés dans les recherches n’ont pas été importés comme intervalles de référence. Les méthodes sans modèle d’appareil documenté restent explicitement identifiées comme telles. Les dates et versions désignent les documents consultés, pas une garantie qu’il s’agit de la notice actuelle du réactif réellement utilisé par la clinique.

## Conservation des conditions

Les colonnes ajoutées à `examenvaleur` sont `reagent`, `source_document_version`, `source_locator`, `age_min_value`, `age_max_value_exclusive` et `age_unit`. Elles complètent la méthode, l’appareil, le prélèvement, le sexe et la population existants. Les bornes d’âge en mois ou années restent calendaires ; elles ne sont pas converties artificiellement en jours. La borne supérieure du nouveau format est exclue. Les anciens champs d’âge en jours restent disponibles, mais une fiche ne peut pas combiner les deux formats.

Les profils sont importés avec une clé stable `method-library-v1:<examen>:<profil>` ; les relances ne les dupliquent pas et n’écrasent pas les adaptations locales. L’écran **Résultats des examens → Configurer les références des examens** propose recherche par méthode, appareil ou réactif et filtre par appareil. Les références sont consultables via leur URL et section source.

## Modification et revue

Configurer une proposition crée une version locale en **brouillon**. Une modification d’un brouillon local crée une nouvelle version ; un profil déjà revu reste conservé lors de la création d’un nouveau brouillon.

Le nouveau rôle **Responsable laboratoire** (`laboratory_manager`) possède les droits de résultats nécessaires et permet de réaliser la revue documentaire. Il n’est attribué automatiquement à aucun compte. L’admin clinique peut l’attribuer au professionnel responsable via la gestion existante des utilisateurs.

Le bouton **Revoir / valider** apparaît pour ce rôle sur les brouillons de sa clinique. Il exige les champs locaux et documentaires complétés, l’identité du responsable, la version attendue et une attestation explicite de vérification. Les champs « à vérifier » ou « non précisé » bloquent la revue. Le serveur refuse la validation des fiches d’une autre clinique, des propositions globales et des versions modifiées entre-temps.

Cette action enregistre le statut **`reviewed` : validée documentaire, inactive**, avec responsable, date, utilisateur ayant effectué l’action et journal d’audit. Elle **ne passe jamais le statut à `validated`** et ne rend pas les valeurs éligibles aux écrans cliniques ou à une interprétation automatique. La sélection du profil réellement applicable à un résultat patient et son activation clinique sont maintenant disponibles comme étapes distinctes, décrites dans laboratory-reference-activation.md. Les brouillons et profils revus ne sont donc pas présentés comme des références déjà utilisées pour les patients.

## Vérifications

`npm run test:lab-references` couvre les profils concurrents Roche/Siemens, les partitions calendaires, le rattachement exact, l’absence de rattachement du glucose sanguin au glucose urinaire, l’idempotence, la conservation des valeurs locales, la copie des métadonnées, les conflits d’âge, les permissions et l’isolation des cliniques. La revue teste aussi le refus sans rôle, le refus d’une fiche incomplète, l’enregistrement du responsable, les conflits de version et l’absence d’activation clinique.

Le filtre par appareil et le préremplissage du formulaire (source, réactif, version, méthode et bornes) ont également été vérifiés dans le navigateur sur un aperçu de test sans données patient.

Évolution : le responsable peut désormais activer ou désactiver un profil revu. Le statut reviewed reste inactif ; seule une activation explicite fait passer à validated. Voir laboratory-reference-activation.md pour les conditions et la conservation historique.
