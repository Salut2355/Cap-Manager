# Cartographie fonctionnelle et architecture de navigation — CAP SAVOIR MANAGER

## 1. Principes directeurs

Cette cartographie répond à la modification du cahier des charges organisant **CAP SAVOIR MANAGER** autour de **8 domaines fonctionnels** accessibles via une **navigation hybride** adaptée au téléphone, à la tablette et à l’ordinateur, sans regroupement artificiel ni surcharge visuelle.

---

## 2. Audit complet des fonctionnalités existantes et prévues

| Fonctionnalité | Domaine | Niveau de navigation | Fréquence | Importance | Dépendances / Liens | Téléphone | Tablette | Ordinateur |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Tableau de bord & KPI réels | **1. Accueil** | Niveau 1 (Direct) | Quotidienne | Critique | Élèves, Groupes, Présences, Finances, Prospects | Accès direct barre basse (`Accueil`) | Barre supérieure | Barre latérale (`Pilotage`) |
| Alertes, échéances & activités récentes | **1. Accueil** | Niveau 1 (Contenu) | Quotidienne | Haute | Finances, Présences | Liste synthétique directe | Grille 2 colonnes | Grille 2 colonnes |
| Actions rapides (`Appel`, `＋ Élève`, `＋ Paiement`, `＋ Dépense`, `Rapports`) | **1. Accueil** / En-tête | Niveau 1 (Action directe) | Quotidienne | Critique | Élèves, Présences, Finances, Rapports | Bouton `＋ Paiement` en-tête + boutons héros | Boutons en-tête & héros | Boutons en-tête & héros |
| Annuaire, recherche & filtres des élèves | **2. Élèves** | Niveau 1 (Direct) | Quotidienne | Critique | Groupes, Paramètres | Accès direct barre basse (`Élèves`) | Barre supérieure | Barre latérale + sous-menu `Annuaire` |
| Inscription d’un nouvel élève & exonération | **2. Élèves** | Niveau 2 (Onglet / panneau) | Hebdomadaire | Critique | Paramètres (niveaux, tarifs, inscription), Finances | Bouton `＋ Ajouter` / sous-onglet `Inscriptions` | Sous-onglet `Inscriptions` | Sous-menu `Inscriptions` |
| Fiche individuelle (scolarité, finances, présences, historique) | **2. Élèves** | Niveau 3 (Dialogue détaillé) | Quotidienne | Critique | Présences, Finances, Groupes | Dialogue plein écran adapté mobile | Dialogue centré | Dialogue centré |
| Anciens élèves & archives | **2. Élèves** | Niveau 2 (Filtre / sous-onglet) | Occasionnelle | Haute | Finances, Présences (préservation historique) | Sous-onglet `Archives` | Sous-onglet `Archives` | Sous-menu `Archives` |
| Vue d’ensemble, effectifs & séances des groupes | **3. Groupes** | Niveau 1 (`Plus` mobile / Direct tablette & desktop) | Hebdomadaire | Haute | Élèves, Présences, Paramètres | Menu `Plus` → `Groupes` + bouton `Retour` | Barre supérieure | Barre latérale (`Scolarité`) |
| Création, modification & horaires des groupes | **3. Groupes** | Niveau 2 (Panneau / sous-menu) | Occasionnelle | Haute | Paramètres, Présences, Élèves | Panneau pliable dans `Groupes` | Panneau pliable | Sous-menu `Nouveau groupe` |
| Affectations et transferts d’élèves entre groupes | **3. Groupes** | Niveau 2 (Action par carte groupe) | Hebdomadaire | Haute | Élèves, Présences | Sélecteur par groupe | Sélecteur par groupe | Sélecteur par groupe |
| Saisie de l’appel (présent, retard, abs. justifiée/non justifiée) | **4. Présences** | Niveau 1 (Direct) | Quotidienne | Critique | Élèves, Groupes, Paramètres | Accès direct barre basse (`Appel`) | Barre supérieure | Barre latérale (`Scolarité`) |
| Historique, filtres & statistiques de présence | **4. Présences** | Niveau 2 (Section / sous-onglet) | Hebdomadaire | Haute | Élèves, Groupes | Section scrollable / sous-onglet | Sous-onglet | Sous-menu `Historique & stats` |
| Paiements, affectations à une échéance & reçus (PDF/JSON) | **5. Finances** | Niveau 1 (Direct) | Quotidienne | Critique | Élèves, Facturation, Paramètres | Accès direct barre basse (`Finances`) | Barre supérieure | Barre latérale + sous-menu `Paiements` |
| Facturation, préparation des échéances & rapprochement | **5. Finances** | Niveau 2 (Onglet `Facturation`) | Mensuelle | Critique | Élèves, Paramètres (tarifs, tolérance) | Onglet horizontal `Facturation` | Onglet `Facturation` | Sous-menu `Facturation` |
| Crédits & remboursements | **5. Finances** | Niveau 2 (Onglets `Paiements` / `Remboursements`) | Occasionnelle | Haute | Paiements, Facturation | Onglet dédié | Onglet dédié | Sous-menu `Remboursements` |
| Dépenses, autres recettes & journal financier | **5. Finances** | Niveau 2 (Onglets `Dépenses`, `Journal`) | Quotidienne | Critique | Accueil, Rapports | Onglets dédiés | Onglets dédiés | Sous-menus `Dépenses`, `Journal` |
| Liste, enregistrement, suivi & conversion des prospects | **6. Prospects** | Niveau 1 (`Plus` mobile / Direct tablette & desktop) | Hebdomadaire | Haute | Élèves (conversion) | Menu `Plus` → `Prospects` + bouton `Retour` | Barre supérieure | Barre latérale (`Gestion & contacts`) |
| Rapports synthétiques & statistiques par période | **7. Rapports** | Niveau 1 (`Plus` mobile / Direct tablette & desktop) | Hebdomadaire / Mensuelle | Haute | Élèves, Groupes, Présences, Finances | Menu `Plus` → `Rapports` + bouton `Retour` | Barre supérieure | Barre latérale (`Pilotage`) + sous-menus |
| Analyse des élèves, groupes, présences, paiements & dépenses | **7. Rapports** | Niveau 2 (Onglets thématiques) | Mensuelle | Haute | Tous registres locaux & synchronisés | Onglets horizontaux + cartes lisibles | Onglets + grilles | Sous-menus + tableaux/grilles |
| Exports de rapports (CSV / JSON par période) | **7. Rapports** | Niveau 2 (Onglet `Exports`) | Mensuelle | Moyenne | Données réelles des registres | Boutons tactiles pleine largeur | Grille 2 colonnes | Grille 2 colonnes |
| Infos centre, niveaux, tarifs, règles d’inscription, reçus | **8. Paramètres** | Niveau 1 (`Plus` mobile / Direct tablette & desktop) | Rare | Haute | Élèves, Finances, Reçus | Menu `Plus` → `Paramètres` + bouton `Retour` | Barre supérieure | Barre latérale (`Configuration`) + sous-menus |
| Paramètres régionaux automatiques (`Africa/Abidjan`, `fr-CI`, `XOF`) | **8. Paramètres** | Niveau 2 (Carte lecture seule) | Automatique | Critique | Tous les 8 domaines | Carte informative | Carte informative | Carte informative |
| Sauvegardes, exports CSV/JSON, restauration & règles de sécurité | **8. Paramètres** | Niveau 2 (Section `Sauvegardes & sécurité`) | Hebdomadaire / Critique | Critique | Tous registres + `DataRestoreRecovery` | Boutons tactiles + contrôle préalable | Grille 2 colonnes | Grille 2 colonnes |

---

## 3. Architecture de navigation hybride retenue

### A. Téléphone (`< 720 px`)
- **Barre inférieure fixe (5 emplacements, 0 doublon)** :
  1. `Accueil` (pilotage rapide)
  2. `Élèves` (annuaire, fiches, inscriptions)
  3. `Appel` (`Présences`, saisie quotidienne)
  4. `Finances` (paiements, dépenses, journal)
  5. `Plus` (ouvre un tiroir inférieur clair donnant accès aux 4 autres domaines : `Groupes`, `Prospects`, `Rapports`, `Paramètres`)
- **En-tête mobile compact** :
  - Bouton **Retour** (`← Retour`) visible dès qu’on quitte l’Accueil ou un sous-contexte, permettant un retour direct d’un geste.
  - Action rapide directe `＋ Paiement` toujours accessible à portée.
- **Navigation secondaire** : Onglets contextuels horizontaux propres à chaque domaine (`Élèves`, `Finances`, `Rapports`, `Paramètres`).

### B. Tablette (`720 px – 1023 px`)
- **Barre de navigation supérieure adaptative** affichant directement les domaines principaux sans barre inférieure encombrante :
  `Accueil`, `Élèves`, `Groupes`, `Présences`, `Finances`, `Prospects`, `Rapports`, `Paramètres` (défilement horizontal fluide si la largeur exacte est contrainte, sans retour à la ligne sur deux lignes).
- **Bouton Retour** + **Fil d’Ariane** discrets lorsque l’utilisateur explore un domaine ou sous-onglet.

### C. Ordinateur (`≥ 1024 px`)
- **Barre latérale structurée en 4 pôles métier** :
  - **Pilotage** : `Accueil`, `Rapports` (sous-menus : *Synthèse*, *Élèves*, *Groupes*, *Présences*, *Finances*, *Exports*)
  - **Scolarité** : `Élèves` (sous-menus : *Annuaire*, *Nouvelle inscription*, *Archives*), `Groupes`, `Présences`
  - **Gestion & contacts** : `Finances` (sous-menus : *Paiements*, *Facturation*, *Remboursements*, *Dépenses*, *Journal*), `Prospects`
  - **Configuration** : `Paramètres`
- **Réduction / Développement** : Bouton dédié permettant de basculer entre la barre latérale complète (`256 px`) et la barre compacte à icônes (`76 px`), état mémorisé localement.
- **Fil d’Ariane contextuel** dans la barre supérieure (`Accueil / Domaine / Sous-vue`) affiché dès qu’un domaine autre que l’Accueil ou une sous-vue est actif.
