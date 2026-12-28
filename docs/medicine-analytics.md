# Analyses et prévisions des médicaments

Accès : **Médicaments et stock → Analyses et prévisions**. Le droit existant `medicineStock.read` et une session clinique active sont requis. Le menu reste dans l’espace clinique ; aucun accès au stock n’est ajouté au super administrateur ou au rôle pharmacie seul.

Le tableau de bord filtre par dépôt/pharmacie, produit et fenêtre historique de 30, 90, 180 ou 365 jours complets, plus l’activité du jour. Il propose les horizons 7, 30 et 90 jours, un graphique interactif accessible au clavier, une table quotidienne, des classements par consommation/marge/rotation, des alertes et le détail par couple produit/emplacement. Cliquer sur un médicament cible également le graphique et les indicateurs sur cet emplacement/produit.

## Sources et règles de comptage

- `medicine_location_balances` : stock actuel de chaque emplacement de la clinique.
- `medicine_location_events` : réceptions, transferts, livraisons, substitutions et pertes. Les stocks initiaux établissent la date de début d’observation mais ne constituent pas une consommation.
- `pharmacy_delivery_events` : prix acquis des livraisons effectivement réalisées. Le rapprochement exige le même identifiant de livraison, la même clinique, le même produit livré, le même type et la même quantité. Une substitution compte le produit réellement délivré.
- `medicine_receipts` / `medicine_receipt_lines` : signaux de péremption des réceptions sur la période. Les dates globales de `tproduit` sont présentées comme signaux catalogue à contrôler.

Les livraisons représentent les sorties aux patients, pas les encaissements. Un transfert interne n’est jamais une vente. Les besoins de chaque emplacement incluent ses livraisons et ses transferts sortants ; les indicateurs de ventes et projections monétaires n’additionnent jamais ces besoins internes aux ventes. Les pertes sont distinctes des consommations prévisionnelles.

Les mouvements globaux historiques non attribués à un emplacement ne sont pas réaffectés arbitrairement. Deux compteurs indiquent les livraisons et mouvements sans emplacement de la clinique sur la période ; ils peuvent se recouper. Les ventes historiques de tables globales sans attribution clinique fiable ne sont pas importées dans les prévisions.

## Prévisions explicables

Le moteur compare des moyennes mobiles de 7, 28, 56 et 90 jours (fenêtres disponibles). Il choisit la plus faible erreur absolue moyenne sur jusqu’à cinq semaines de tests rétrospectifs à origine glissante ; chaque test utilise seulement les observations antérieures à sa semaine de validation. Les égalités privilégient la fenêtre plus longue. La prévision finale multiplie la moyenne choisie par l’horizon. Les jours sans sortie, après le premier mouvement de la paire, sont inclus. Le jour courant est exclu de l’apprentissage pour éviter de traiter une journée incomplète comme une baisse de demande.

Moins de 14 jours complets observables ou aucune sortie observée : valeurs NULL et mention **Historique insuffisant**, sans quantité de commande inventée. Un stock présent sans sortie depuis 30 jours peut toutefois générer une alerte de faible rotation. Les quantités sont indicatives, arrondies à trois décimales ; le conditionnement, la quantité minimale fournisseur et les conditionnements de commande ne sont pas modélisés.

La confiance est un **indice de qualité**, pas une probabilité :

- Élevée : au moins 90 jours, 30 jours avec sorties, quatre validations, erreur relative WAPE ≤ 25 %.
- Modérée : au moins 28 jours, sept jours avec sorties, deux validations, WAPE ≤ 60 %.
- Faible : autres prévisions calculables ; un horizon supérieur à l’historique reste faible. Une rupture actuelle abaisse une confiance élevée à modérée.

L’erreur WAPE est la somme des erreurs absolues hebdomadaires divisée par la somme des sorties réellement observées sur ces semaines ; elle est indisponible si le dénominateur est nul. Les tests de sélection sont internes et ne constituent pas une validation indépendante. Les fourchettes prennent le maximum d’un terme de dispersion quotidienne, d’un terme minimal de dispersion et de l’erreur rétrospective extrapolée ; elles ne garantissent **aucun taux de couverture statistique**. Leur cumul sur plusieurs produits est conservateur, sans modèle de corrélation.

La saisonnalité annuelle, les campagnes, les changements de population et la demande non satisfaite pendant les ruptures ne sont pas modélisés. Les prévisions portent sur les sorties observables, susceptibles de sous-estimer la demande réelle en cas de manque de stock.

## Recommandations

Les paramètres de l’analyse sont le délai d’approvisionnement (défaut 7 jours), la sécurité (7 jours) et le cycle de commande (30 jours), réglables dans l’interface. Ils ne sont pas déduits automatiquement des fournisseurs, car la date de commande initiale et les délais constatés ne sont pas enregistrés.

- Couverture = stock actuel / sorties moyennes prévues par jour.
- Date conseillée = aujourd’hui + max(0, couverture − délai − sécurité), en jours entiers.
- Quantité conseillée = max(0, sorties/jour × (délai + sécurité + cycle) − stock actuel), arrondie vers le haut à 0,001.
- Surstock : stock supérieur aux sorties prévues de 90 jours plus la sécurité.
- Les produits ou emplacements archivés n’ont pas de commande recommandée.

Ces quantités ne constituent pas une optimisation économique EOQ : coût fixe de commande, commandes en transit et contraintes fournisseur sont inconnus. Le moteur n’exécute aucune commande, livraison, sortie ou transfert. Les dates catalogue ou des anciennes réceptions ne prouvent pas qu’un lot est encore présent ; les alertes demandent un contrôle physique. Aucun inventaire FEFO ni quantité restante par lot n’est supposé.

## Rentabilité

Valeur des livraisons connue : quantité × `billed_unit_price` acquis en CDF. Marge brute connue : recette acquise − quantité × `billed_purchase_price` × `billed_exchange_rate`, uniquement sur les lignes possédant ces trois valeurs valides. Les unités avec prix connu et celles avec prix/coût connus sont affichées séparément. Aucun remplacement par le prix actuel du catalogue, ni coût manquant supposé nul. Les classements de marge privilégient les produits avec marge calculable ; les coûts nuls explicitement acquis restent des coûts nuls.

La valeur projetée applique le prix moyen acquis connu aux livraisons prévues du produit/emplacement. Elle est indisponible sans prix acquis et n’anticipe pas les variations futures de prix. La marge brute n’est ni un bénéfice net ni un montant encaissé ; frais généraux, retours non attribuables et taxes ne sont pas inventés.

## Confidentialité et intégrité

Calcul local au serveur, sans appel à un service externe ni nouvelle dépendance. Les requêtes filtrent systématiquement la clinique authentifiée. Aucune identité patient, ordonnance, coordonnées ou identité de soignant n’est sélectionnée ou renvoyée. La réponse est `private, no-store`. Les paramètres sont validés et les requêtes paramétrées. Le rapprochement des types de mouvement utilise une comparaison binaire pour supporter les collations différentes des tables historiques.

Les lectures s’effectuent dans une transaction REPEATABLE READ pour un instantané cohérent des stocks et événements. Le module ne comporte aucune requête d’écriture. L’API limite les calculs à 30 requêtes/minute par IP et 20 000 couples stock ; au-delà, elle demande un filtre plus précis et ne retourne pas de résultat tronqué. L’interface recalcule chaque minute visible, au retour sur la page et après les révisions de stock. Les filtres et paramètres sont ceux de l’analyse en cours, sans envoi externe ni sauvegarde d’un profil personnel.

## Validation et activation

`npm run test:medicine-analytics` : calculs 7/30/90, confiance, dispersion, historique court, jour incomplet, transfert distinct des ventes, substitutions, marge partiellement documentée, péremption, collations différentes, droits, isolement des cliniques, absence de données patient et absence de modification des soldes, dans une base temporaire supprimée après le test.

La navigation, les horizons et le cas sans historique ont été vérifiés au navigateur sur des données fictives. Le calcul sur la base locale a aussi été contrôlé en lecture seule : environ 2 980 couples stock, historique attribué encore trop récent pour produire des prévisions numériques au moment de la mise en place. Aucune donnée de consommation artificielle n’a été ajoutée à la clinique.

Aucune migration obligatoire. Après déploiement du code, redémarrer l’API (`npm run server:compiled`) puis actualiser le client. Les tables opérationnelles restent inchangées.
