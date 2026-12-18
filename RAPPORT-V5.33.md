# RAPPORT V5.33 — Module « Élèves » (école de formation)

> Date : 18 décembre 2026 — application « CRM n8n », base : v5.32 (tous correctifs conservés).
> Contexte : KROMA est une école de formation. Elle a des élèves et des contacts B2B ; chaque élève paie ses formations soit **complet**, soit **par tranches**. Le module « Élèves » répond exactement à ce besoin.

## 1. Ce qui a été ajouté

### 1.1 Navigation

- Rubrique **« Élèves »** dans le groupe **Clients** (icône casquette), entre Contacts et Alertes.
- Permission par compte : « Élèves » est cochable dans la page Utilisateurs (comme les autres rubriques) ; côté serveur, les 4 nouvelles tables sont protégées par la même règle `students`.
- Fiches élève accessibles par `#student/{id}` avec la même garde d'accès.

### 1.2 Données (4 tables, SQLite et PostgreSQL)

| Table | Contenu |
| --- | --- |
| `formations` | catalogue : nom, prix, durée, description, active |
| `students` | élève : nom, prénom, téléphone, WhatsApp, email, statut (actif/inactif/diplômé), notes |
| `enrollments` | inscription : élève × formation, **mode** (complet / tranches), total, statut, début |
| `installments` | **échéancier** : inscription, n° de tranche, montant, échéance, payée (oui/non), date d'encaissement, méthode |

Règles de sécurité appliquées : whitelist stricte des champs (même mécanique que les autres tables), identifiants SQL contrôlés, audit log (création d'inscription, régénération d'échéancier, suppressions en cascade).

### 1.3 Logique de paiement

- **Paiement complet** : une seule tranche du montant total, échéance = début de formation.
- **Par tranches** : nombre de tranches au choix (2 à 24) ; **montants égaux, le reste non divisible porte sur la dernière tranche** — vérifié : 25 000 DA ÷ 3 → 8 333 + 8 333 + **8 334** (la somme fait toujours exactement le total). La 1re échéance et l'écart entre tranches (jours, défaut 30) sont réglables.
- **Encaissement** : bouton « Encaisser » par tranche (méthode : Espèces / Virement / Chèque / CIB-Edahabia + date) ; réversible par un bouton « annuler l'encaissement ».
- **Retard** : une tranche non payée dont l'échéance est dépassée s'affiche « En retard » (badge rouge), compte dans les KPI de la fiche et de la rubrique.
- **Régénération de l'échéancier** : redécoupe le **restant dû** (total − tranches déjà payées) en n tranches ; les tranches encaissées ne sont jamais touchées. Vérifié : restant 16 667 DA → 8 333 (05/01) + 8 334 (04/02), la tranche payée conservée.
- Une formation utilisée par des inscriptions ne peut pas être supprimée (message explicite) — on la désactive dans le catalogue. Supprimer un élève ou une inscription efface proprement ses tranches (cascade).

### 1.4 Interface (guidée par les recommandations de l'audit v5.32)

- Liste « Élèves » : KPI globaux (élèves actifs, encaissé, reste à payer, élèves en retard), tableau avec avancement (barre de progression), badge de retard, changement de statut en ligne ; clic sur une ligne → fiche.
- Onglet « Formations » : catalogue avec prix, durée, nombre d'inscriptions, bascule active/inactive.
- Fiche élève : phrase d'objectif sous le titre, aide « ? », actions (Nouvelle inscription / Modifier / Supprimer), KPI de l'élève, coordonnées, puis **une carte par inscription** avec progression, reste à payer et échéancier détaillé.
- Responsive : échéanciers convertis en cartes sous 720 px, emails longs coupés dans les fiches (`.row`), actions empilées sur mobile.

### 1.5 Agents IA (bonus cohérent)

La documentation MCP/OpenAPI expose formations, students, enrollments, installments : un agent n8n/LibreChat autorisé peut créer un élève, l'inscrire et encaisser une tranche — utile pour un chatbot d'inscription KROMA.

## 2. Validation effectuée (navigateur réel, base neuve)

Serveur lancé localement (v5.33.0), compte admin, entreprise « KROMA Formation ».

- **Scénario métier complet exécuté** : 2 formations (Anglais débutant 25 000 DA / 3 mois ; Français conversation B1 18 000 DA), 2 élèves, inscription « par tranches » (25 000 DA / 3 → 8 333 + 8 333 + 8 334, échéances à 30 jours), inscription « complet » (1 échéance 18 000 DA), encaissement de la tranche 1 **via l'interface** (dialog méthode + date), régénération d'échéancier (restant 16 667 DA → 2 tranches), retard détecté automatiquement sur les échéances passées.
- **API vérifiées** : création en cascade de l'échéancier, retour `{tranches}`, contrôle « élève/formation requis », total > 0 requis, régénération `{ok, rest, tranches}`.
- **Détecteur de débordement** : 9 contrôles (3 pages × 1280/390/360) → **0 défaut** après correction d'un dernier cas (emails longs dans les fiches — coupure ajoutée aux valeurs `.row`).
- **Bugs trouvés et corrigés pendant la validation** : le POST d'interception des inscriptions masquait la sous-action `…/schedule` (corrigé : la création ne capte que les POST sans id) ; jetons email longs non coupés dans les fiches (corrigé).
- Tests projet : `node --test` → **46/46 réussis** ; `node --check server.mjs` + vérification syntaxique des 5 blocs `<script>` du front → OK.

## 3. Limites assumées

- L'échéancier utilise un écart **en jours** entre tranches (défaut 30) — pas de gestion « le 5 de chaque mois » calendrier précis ; suffisant pour une école et modifiable tranche par tranche via l'API.
- Pas de rappel automatique WhatsApp/Email dédié aux tranches d'élèves (les rappels existants portent sur contrats/paiements B2B) — extension possible en v5.34 en branchant les règles `wa_rules` sur `installments`.
- Un contact B2B reste géré dans « Contacts » : le module Élèves est volontairement séparé (l'école a les deux publics), sans duplication automatique entre les deux.
