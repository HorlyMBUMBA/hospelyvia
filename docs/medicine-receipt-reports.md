# Rapports des approvisionnements

Dans **Médicaments et stock → Approvisionnements → Rapports : synthèse et détail**, la synthèse reprend les réceptions de la clinique. Elle est également disponible dans l’historique des opérations. Le panier de saisie reste accessible par **Nouvel approvisionnement**.

Filtres : dates de réception inclusives, dépôt/pharmacie, fournisseur et recherche littérale dans le N° Appro. Les emplacements et fournisseurs archivés restent sélectionnables pour consulter leur historique. Pagination de 50 bons ; les totaux concernent tous les résultats filtrés, et non la page seule ou les 100 dernières réceptions.

Le détail présente la référence, le fournisseur enregistré à la réception, la destination, le réceptionnaire, les médicaments et unités, quantités, prix d’achat enregistrés, montants et dates d’expiration. Le nom et l’unité du médicament proviennent du catalogue actuel ; les prix et dates d’expiration proviennent des lignes de réception. Le prix actuel du catalogue ne remplace jamais un coût de réception absent.

**Imprimer la synthèse / PDF** prépare tous les résultats filtrés (A4 paysage). Au-delà de 10 000 bons, une erreur demande d’affiner les filtres, sans produire un rapport tronqué. **Imprimer le détail / PDF** prépare un bon A4 portrait avec entête clinique et emplacements de signature. Le navigateur permet de choisir une imprimante ou « Enregistrer en PDF ».

La réception existante ne conserve pas de devise ni de taux de change acquis : les rapports conservent donc l’unité monétaire des prix saisis et l’indiquent explicitement. Ils n’appliquent pas un taux actuel aux anciens achats et n’inventent pas une valorisation historique en CDF. Un prix NULL est signalé « Non renseigné » et exclu du total connu ; un prix zéro enregistré reste zéro. Les prix de vente et marges ne sont pas ajoutés au total d’achat.

L’accès exige la session clinique et `medicineStock.read`, comme les approvisionnements existants. Chaque requête est limitée à la clinique connectée. Les rapports sont en lecture seule et ne modifient ni stock, ni panier, ni achats, ni factures.

Validation : `npm run test:receipt-reports`, avec une base temporaire isolée, couvre l’historique au-delà de 100 bons, les filtres, la pagination et l’export, les dates invalides, les coûts historiques, les prix NULL/zéro, les droits et l’isolation entre cliniques. La navigation synthèse → détail a été vérifiée dans le navigateur sur des données fictives.

Après une validation réussie du panier, l’interface ouvre les rapports et charge automatiquement le bon par l’identifiant renvoyé par l’API. Le champ « Médicament — recherche ou scan » est deux fois plus large que chaque champ quantité, prix ou expiration sur grand écran, puis occupe toute la ligne sur tablette et mobile. Le bouton de validation conserve sa taille habituelle. La route des rapports exige le redémarrage de l’API après déploiement ; elle a été activée et vérifiée sur la base locale en lecture seule.
