# AUDIT DE L’EXISTANT — REFONTE DE CAP SAVOIR MANAGER

**Référence :** Cahier des charges consolidé & Modification de l’architecture fonctionnelle à 8 domaines  
**Méthode :** Inspection complète des fichiers UI (`index.html`, `css/style.css`), modules métier (`js/*.js`), synchronisation (`src/client/cloud-sync.ts`), PWA (`manifest.json`, `service-worker.js`) et contrats de tests (`tests/*.test.js`).

---

## 1. Inventaire des fichiers & dépendances

| Couche | Fichiers | Rôle & dépendances |
|---|---|---|
| Structure & Shell | `index.html` | Shell hybride (sidebar desktop rétractable, barre tablette, barre basse mobile 5 emplacements + feuille `Plus`), 8 panneaux `data-app-panel`, modales natives. |
| Design System | `css/style.css` | Palette antérieure (`#101D40` / `#FF781F` / `#F5F6FA`), grilles responsives, cartes, onglets, états de focus et impression. |
| Intégrité & Stockage | `js/storage-recovery.js` | Verrouillage Web Locks (`cap-savoir-data-write`), journal de restauration SHA-256 (`cap-savoir-restore-journal-v1`), blocage sûr sur lecture corrompue. |
| Temps & Devise CI | `js/abidjan-time.js`, `server.ts` (`/api/time`) | Référentiel unique `Africa/Abidjan` (UTC+0), `fr-CI`, `JJ-MM-AAAA`, `HH:mm`, `XOF`/`FCFA`, resynchronisé sur `/api/time` et en-tête `Date`. |
| Configuration | `js/settings.js` | Paramètres du centre, solde initial de trésorerie, frais d’inscription, tolérance (15 j), groupes/horaires et niveaux/tarifs centralisés. |
| Scolarité | `js/students.js` | CRUD élèves, UUID, `levelHistory`, archivage non destructif, fiche individuelle (`<dialog>`), export CSV/JSON et restauration vérifiée. |
| Présences | `js/attendance.js` | Appel par date/groupe planifié, statuts (`present`, `late`, `excused`, `absent`), état séance (`planned`, `completed`, `cancelled`), journal des corrections (`revisions`), stats filtrables. |
| Finances & Prospects | `js/operations.js` | Échéances/cycles (dates 29–31 gérées), paiements partiels/idempotents, crédits, remboursements bornés, dépenses, autres recettes, rapprochement anciens élèves, reçu imprimable (`DIG-...` + papier), prospects & conversion anti-doublon. |
| Rapports | `js/reports.js` | Module analytique distinct de l’Accueil : synthèse, élèves/niveaux, groupes, assiduité, finances, exports CSV/JSON par période. |
| Orchestration | `js/app.js` | Navigation 8 domaines, historique `Retour`, fil d’Ariane, Tableau de bord réel, vue Groupes dérivée, Service Worker. |
| Synchronisation & Cloud | `src/client/cloud-sync.ts` | Auth Google Firebase facultative + `PUT/GET /api/sync` vers PostgreSQL/Cloud SQL (`europe-west2`), sans masquer le mode local. |
| PWA | `manifest.json`, `service-worker.js` | Cache réseau-puis-repli (`v10`), icône SVG/ICO, gestion 503 propre hors ligne. |

---

## 2. Classification en 5 catégories (Section 1.3)

### 1. Fonctionnel et à conserver
- `js/storage-recovery.js` : verrouillage exclusif `navigator.locks`, journal de restauration avec empreinte SHA-256 et rollback.
- `js/abidjan-time.js` + `/api/time` : horodatage `Africa/Abidjan` indépendant du navigateur client, dates civiles `JJ-MM-AAAA`, format 24h `HH:mm` et `FCFA`.
- `js/operations.js` (cœur comptable) : calculs de cycles (fin de mois 29/30/31), séparation dépenses/remboursements/autres recettes, protection anti-doublon opérateur & espèces, contrôle cahier papier (`009` réservé), reçu numérique `DIG-...` et impression thermique 80 mm, validation de sauvegarde v3/v4.
- `js/settings.js` : configuration centralisée des groupes (G1/G2/G3 + personnalisés), niveaux/tarifs et paramètres régionaux.
- `js/reports.js` : domaine Rapports distinct du tableau de bord, filtrage par période et exports CSV/JSON.
- `js/app.js` (navigation hybride) : barre basse mobile 5 emplacements + tiroir `Plus`, barre tablette 8 domaines, sidebar desktop rétractable, bouton `← Retour` et fil d’Ariane.
- `src/client/cloud-sync.ts` : synchronisation optionnelle authentifiée via Bearer token.

### 2. Fonctionnel mais à améliorer
- **`css/style.css` & `index.html` (`theme-color`)** : migrer les variables CSS vers la palette validée (`#172B46`, `#29445F`, `#F5F4F0`, `#FFFFFF`, `#F28A45`, `#27856F`, `#DCE8F0`, `#E9E5F2`, `#C94F55`, `#D99A32`, `#64748B`) en garantissant le contraste WCAG AA et des replis opaques sans glassmorphism sur les listes denses.
- **Accueil (`js/app.js` — `renderDashboard`)** : préciser la période sur chaque indicateur financier (ex. *Cumul enregistré à ce jour*) et ajouter un indicateur/rappel explicite des **montants restant à payer** + accès rapide *＋ Prospect*.
- **Fiche individuelle élève (`js/students.js` — `showDetails`)** : afficher l’historique des transferts de groupe et proposer un accès direct d’impression de reçu sur les paiements listés.
- **Groupes & transferts (`js/students.js`, `js/app.js`)** : conserver l’historique daté des changements de groupe (`groupHistory`) dans `setGroup()` et `update()` sans modifier les séances ni factures passées.

### 3. Incomplet
- **Prévention des doubles soumissions (Section 7)** : plusieurs formulaires (`student-form`, `attendance save`, `operation-form`, `group-form`, `settings`) n’affichent pas encore un état de chargement explicite avec désactivation temporaire du bouton pendant l’écriture asynchrone.
- **Indicateurs non uniquement chromatiques pour les présences (Sections 5.4 & 12)** : les statuts `Présent`, `En retard`, `Absence justifiée`, `Absence non justifiée` doivent toujours associer un signe visuel distinct (`✓`, `◷`, `ⓘ`, `✕`) au libellé dans les listes, compteurs et fiches.
- **Connectivité PWA réelle (Section 9)** : `service-worker.js` assure déjà le cache hors ligne, mais l’interface n’affiche pas encore d’indicateur réel basé sur `navigator.onLine` / événements `online` & `offline` pour prévenir l’utilisateur sans prétendre synchroniser en l’absence de réseau.

### 4. Défaillant
- *Aucune défaillance critique sur la persistance ni les calculs existants détectée lors de l’audit.* Point mineur de contraste/conformité : certains contrastes de texte sur fond `#F28A45` ou `#C94F55` doivent être ajustés (encre `#172B46` sur orange `#F28A45` ; teinte texte `#A6343A` sur blanc pour les messages d’erreur tout en conservant `#C94F55` pour bordures/accents).

### 5. Absent et nécessaire
- **Recherche globale légère (`Section 6`)** : ajout d’une recherche globale accessible depuis l’en-tête (`Rechercher…`) interrogeant les registres locaux réels (élèves par nom/téléphone, groupes, prospects, paiements/reçus par référence opérateur/`DIG-...`/papier, dépenses et autres recettes) avec distinction claire des types et ouverture directe de l’élément ciblé.

---

## 3. Risques identifiés & garde-fous de migration
1. **Intégrité du stockage (`localStorage` + `DataRestoreRecovery`)** : aucune clé de stockage (`cap-savoir-students-v1`, `cap-savoir-attendance-v1`, `cap-savoir-operations-v1`, `cap-savoir-settings-v1`) ni format d’export v4 ne sera modifié de façon cassante (`groupHistory` est optionnel et rétrocompatible).
2. **Contrats HTML/DOM existants (`tests/structure.test.js` & `tests/ui-contract.test.js`)** : conserver exactement les 5 scripts `./js/...` dans `index.html` (tout nouveau module comme `/js/global-search.js` est chargé avec un chemin absolu `/js/...`), et conserver exactement 5 `<button>` dans `<nav class="mobile-nav">`.
3. **Cache PWA (`service-worker.js`)** : incrémenter `CACHE_NAME` et ajouter toute nouvelle ressource statique à `FILES_TO_CACHE`.

---

## 4. Examen approfondi des 3 sujets critiques avant déploiement

### 4.1. Sujet 1 — Architecture technique réelle (stockage local, backend et synchronisation)
1. **Stockage local navigateur (`localStorage`)** :
   - 4 registres principaux (`cap-savoir-students-v1`, `cap-savoir-attendance-v1`, `cap-savoir-operations-v1`, `cap-savoir-settings-v1`) et 1 journal de restauration (`cap-savoir-restore-journal-v1`).
   - Toutes les écritures critiques passent par `DataRestoreRecovery.withLock` (Web Locks `cap-savoir-data-write`) avec vérification lecture/écriture post-sauvegarde et empreinte SHA-256 avant toute restauration.
2. **Backend Express & Cloud SQL PostgreSQL (`europe-west2`)** :
   - Serveur Node.js (`server.ts`, port `3000`, `npm run start` via `node server.ts` sur Node 22) exposant `/api/time` (référence horaire `Africa/Abidjan`) et `/api/sync` (`GET` / `PUT`).
   - Persistance relationnelle via Drizzle ORM (`src/db/schema.ts`, `src/db/sync.ts`) dans Cloud SQL PostgreSQL (`europe-west2`).
   - **Écart corrigé lors de cet audit** : la colonne `group_history` (`jsonb`) manquait dans `students` (`src/db/schema.ts`) et dans les mappages `getUserSnapshot`/`replaceUserSnapshot` (`src/db/sync.ts`), ce qui risquait d’effacer l’historique des transferts lors d’une synchronisation cloud. Ce schéma et son mappage ont été complétés et poussés sur Cloud SQL.
3. **Synchronisation client (`src/client/cloud-sync.ts` → `dist/cloud-sync.js`)** :
   - Connexion Google Firebase facultative : en mode hors connexion ou non connecté, les données restent strictement locales sans jamais afficher une fausse confirmation distante (Section 9).
   - Suivi d’état réel (`signed-out`, `idle`, `syncing`, `synced`, `pending`, `error`), marqueur persistant `cap-savoir-cloud-pending-v1` en cas de modification hors ligne ou d’erreur HTTP/réseau, et reprise automatique dès le retour du réseau (`online`).

### 4.2. Sujet 2 — Sécurité (sauvegardes, droits d’accès, protection des données et traçabilité)
1. **Sauvegardes et exports** :
   - Sauvegardes JSON v4 complètes (`exportBackup()` / `restoreBackup()`) avec sauvegarde automatique préalable et rollback SHA-256 en cas d’échec.
   - Exports CSV (`js/students.js` et `js/reports.js`) neutralisés contre l’injection de formules tableur (`=`, `+`, `-`, `@`, tabulation, retour chariot) tout en préservant les montants numériques.
2. **Authentification, droits d’accès et cloisonnement** :
   - Toutes les routes `/api/sync` vérifient un jeton Firebase ID Token côté serveur (`requireAuth` dans `src/middleware/auth.ts`), valident la structure JSON (`isValidSyncPayload`), utilisent des requêtes SQL paramétrées (Drizzle ORM) et cloisonnent chaque table par `users.id`.
   - En-tête `x-powered-by` désactivé, `Cache-Control: no-store` sur les réponses API/HTML, aucun secret exposé côté client.
   - **Limite architecturale documentée** : le modèle actuel isole les données par compte Google authentifié (`users.uid`). Un contrôle d’accès multi-rôles multi-utilisateurs sur un même centre (ex. Direction / Secrétariat / Enseignant avec permissions granulaires serveur) nécessitera une table d’appartenance établissement (`school_memberships`) dans une phase ultérieure.
3. **Traçabilité & règles financières** :
   - Historique des changements de niveau (`levelHistory`), des transferts de groupe (`groupHistory`), révisions d’appel (`revisions`), reçus numériques uniques (`DIG-...`) et contrôle manuel du cahier papier (`009`).
4. **Isolation Firebase Hosting (`firebase.json` & `.firebaserc`)** :
   - Le script `tools/prepare-hosting.mjs` assemble un dossier `hosting/` dédié ne contenant **que** les fichiers publics frontend (`index.html`, `css/`, `js/`, `assets/brand/`, `dist/cloud-sync.js`, `manifest.json`, `service-worker.js`, favicons), empêchant toute exposition de `server.ts`, `src/db/`, `tests/` ou `.env*` lors du déploiement Firebase Hosting.

### 4.3. Sujet 3 — Correspondance des maquettes existantes et validation de la refonte
- L’interface actuelle (`index.html`, `css/style.css`, `CARTOGRAPHIE_NAVIGATION.md`) correspond déjà à l’architecture hybride à 8 domaines (`Accueil`, `Élèves`, `Groupes`, `Présences`, `Finances`, `Prospects`, `Rapports`, `Paramètres`) sans duplication de navigation : barre basse mobile à 5 emplacements + tiroir `Plus`, barre tablette à 8 domaines, barre latérale desktop rétractable, bouton `← Retour` et fil d’Ariane.
- La palette validée (`#172B46`, `#29445F`, `#F5F4F0`, `#FFFFFF`, `#F28A45`, `#27856F`, `#DCE8F0`, `#E9E5F2`, `#C94F55`, `#D99A32`, `#64748B`), le Glassmorphism conditionnel avec replis opaques et les logos sources intacts (`assets/brand/source/`) sont appliqués sans reconstruire les modules existants.

