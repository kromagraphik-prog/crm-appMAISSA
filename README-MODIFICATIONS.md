# CRM v4.9 — Modifications apportées

Version 4.9.0, construite sur la v4.8 (rubrique Email). **Toutes les fonctions existantes sont conservées** — cette version change le comportement de la boîte Email et corrige le bug de « chargement à chaque fois ».

## 1. Seulement les NOUVEAUX emails (plus les anciens)

- À la **première vérification** d'une boîte (et après chaque changement de compte), tous les messages **déjà présents sur le serveur sont ignorés** : ils ne sont **ni téléchargés, ni affichés, ni alertés**. La boîte du CRM démarre à zéro et ne montre que ce qui **arrive à partir de maintenant**.
- Fini la rafale d'import du stock existant (jusqu'à 50 messages par vérification en v4.8) : c'était la cause principale des alertes en série et du rechargement permanent de la page Email.
- KPI renommé : **« Nouveaux emails reçus »**. La page affiche le message « Seuls les nouveaux emails s'affichent — les anciens messages de votre boîte sont ignorés ».
- Bouton **« Effacer et repartir de zéro »** dans Réglages : efface la boîte du CRM et refait la baseline (tout ce qui reste sur le serveur est de nouveau traité comme ancien).

## 2. Filtres

- **Recherche instantanée** (expéditeur, adresse, sujet, contenu) — maintenant insensible à la casse, calculée côté serveur.
- **Puces de filtre « Tous (n) » / « Non lus (n) »** avec compteurs en direct ; l'état du filtre reste en place pendant la navigation dans la liste.
- Nouvelle réponse API : `GET /api/emails?q=…&unread=1` renvoie `{ emails, counts: { all, unread, shown } }`.

## 3. Supprimer les emails (ils ne reviennent plus)

- **Case à cocher sur chaque email** + « Tout sélectionner » → **barre d'actions en lot** : Marquer comme lus · Désélectionner · **Supprimer la sélection**.
- **« Supprimer »** sur chaque ligne (et dans la fenêtre de lecture) avec confirmation explicite.
- **Liste d'oubli** (table `mail_deleted`) : un email supprimé (ou sorti par la rétention des 400 derniers) est mémorisé par son UID POP3 et **n'est plus jamais réimporté ni réalerté** — c'est la correction du bug où les emails supprimés revenaient à chaque vérification de 60 s, en recréant des alertes et en rechargeant la page en boucle (« il charge à chaque fois »).
- Les **alertes « Email reçu »** liées aux emails supprimés sont **résolues automatiquement** (plus d'alertes fantômes dans la cloche).
- Confirmation « Supprimer … ? Ils ne seront plus jamais réimportés ni réalertés » sur chaque suppression.

## 4. Interface plus fluide (fin des rechargements)

- Ouverture, lu/non lu et suppression d'un email **ne rechargent plus toute la page** : seule la liste se met à jour sur place (les badges sont rafraîchis discrètement).
- Barre d'actions en lot animée (apparition douce), cohérente avec le style SaaS UI kit de la v4.7.

## Aucune migration manuelle, aucune nouvelle dépendance

- Table `mail_deleted` créée automatiquement au démarrage (`CREATE TABLE IF NOT EXISTS`, index unique sur l'UID) — SQLite comme PostgreSQL.
- **Au premier démarrage de la v4.9**, la première vérification vide automatiquement les anciens emails importés par la v4.8 et ignore le stock du serveur : vous démarrez proprement avec « nouveaux emails seulement ».
- Changement de compte (serveur ou identifiant) : la boîte ET la liste d'oubli repartent à zéro, baseline refaite.
- Rétention conservée : les **400 derniers emails** sont conservés dans la boîte du CRM (les uids sortis passent en liste d'oubli).

## Côté API & agents (inclus)

- `GET /api/emails` (filtres `?q=` + `?unread=1` + compteurs), `GET /api/emails/{id}`, `POST /api/emails/check` (renvoie `baseline: n` quand la baseline ignore n anciens messages), `POST /api/emails/test`, `POST /api/emails/settings`, `POST /api/emails/read-all`, `POST /api/emails/bulk-seen {ids}`, `POST /api/emails/bulk-delete {ids}` ou `{q, unread}` (filtre courant), `POST /api/emails/reset`, `PUT /api/emails/{id}`, `DELETE /api/emails/{id}`, `GET /api/emails/status` (champ `baseline`).
- `GET /api/notifications` renvoie toujours `mail` (non-lus) pour le badge.
- **MCP CRM : 20 outils** — ajout de `delete_email` : vos agents IA peuvent supprimer un email (il ne reviendra plus).
- `/openapi.json` documente la suppression (`deleteEmail`) et les filtres de liste.

## Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable obligatoire (`MAIL_POLL` reste facultatif, défaut 60 s).
3. Redéployez — rien à configurer de plus. Au premier contrôle, les anciens messages sont ignorés automatiquement ; la boîte ne montre que les nouveaux emails arrivés après la mise à jour.

## Fichiers

| Fichier | Changements v4.9 |
|---|---|
| `index.html` | Vue Email « nouveaux emails seulement » (texte, KPI, état vide) ; puces de filtre Tous/Non lus avec compteurs ; cases à cocher + Tout sélectionner + barre d'actions en lot (marquer lus / supprimer la sélection) ; bouton « Effacer et repartir de zéro » dans Réglages + encadré explicatif ; mise à jour sur place (sans rechargement de page) pour ouverture/lu/suppression ; styles v4.9 (`.mfil`, `.mfchip`, `.mck`, `.mrow.sel`, `.mbulk`) |
| `server.mjs` | Table `mail_deleted` (liste d'oubli des uids) ; baseline « premiers emails ignorés » dans `popSync` (aucun import du stock existant) ; uids ignorés pris en compte dans la détection des nouveaux messages ; rétention sans réimport ; `GET /api/emails` avec filtres + compteurs ; `bulk-seen`, `bulk-delete` (sélection ou filtre courant), `reset` ; suppression unitaire avec oubli + résolution d'alerte ; changement de compte = reset complet ; MCP 20 outils ; OpenAPI deleteEmail |
| `package.json` | version 4.9.0 |
| `package-lock.json` | version 4.9.0 |
| `Dockerfile` / `.dockerignore` | inchangés |

## Conservé de la v4.8 (rappel)

- Rubrique **Email** entre « Dashboard n8n » et « Consignes du chatbot », badge indigo non-lus, lecture POP3 native (Gmail, Outlook, OVH, Orange, Free, La Poste, Yahoo, iCloud), vérification 60 s, alertes toast 🔔 / cloche / onglet Alertes.
- Design **« SaaS UI kit »**, contacts façon Google Sheets (dossiers, cases à cocher, colonnes, import CSV/Google Sheets), interface épurée (aide repliée), barre latérale réductible, Assistant IA, MCP CRM, API CRM (Bearer API_KEY), connexion identifiant/mot de passe.
