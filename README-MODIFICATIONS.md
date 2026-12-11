# CRM v4.1 — Modifications apportées

Version 4.1.0, construite sur la v4.0 (fenêtres centrées, chat IA type GLM, contacts enrichis, connexion admin). Toutes les fonctions sont conservées.

Cette version apporte : **toutes les connexions regroupées dans Paramètres**, un **Webhook Alertes** pour recevoir vos alertes créées dans n8n, la **clé API CRM visible et copiable** pour connecter n8n, et un **serveur MCP** pour brancher vos agents IA directement sur le CRM.

---

## 1. Paramètres : toutes les connexions au même endroit

Fini les adresses éparpillées dans plusieurs onglets. La page **Paramètres** liste maintenant tout, avec un sommaire cliquable (1 → 5), un bouton **Copier** sur chaque adresse, un exemple prêt à l'emploi et un bouton de test là où c'est utile :

1. **Webhook Contact** — l'adresse à coller dans votre formulaire (site web, n8n, Google Forms, Make…) pour recevoir les contacts automatiquement : nom, email, téléphone, **formation**, **entreprise**, **statut**, **commentaire**, source. Boutons Copier / Régénérer. (Déplacé depuis l'onglet Contacts, qui affiche maintenant un simple bandeau renvoyant vers Paramètres.)
2. **Webhook Alertes (n8n)** — voir ci-dessous.
3. **API CRM** — adresse de base + **clé API masquée avec bouton « Afficher la clé » et Copier**, tableau des endpoints (`/api/contacts`, `/api/leads`, `/api/tasks`, `/api/hooks/alert`, `/api/export`…) et exemple `curl`. Vous pouvez enfin voir la clé sans ouvrir Coolify.
4. **MCP agents IA** — voir ci-dessous.
5. **Connexion du chatbot** — l'adresse du webhook qui reçoit les consignes (déplacée depuis l'onglet « Consignes du chatbot », qui garde l'édition des consignes et le journal des envois).

Restent en bas de page : connexion n8n (tableau de bord), LibreChat, sécurité, alertes automatiques du CRM et variables Coolify.

## 2. Vos alertes créées dans n8n → CRM

Vous créez vos workflows d'alertes dans n8n ; le CRM les reçoit via une **adresse à token** (aucune clé à configurer dans n8n) :

- `POST https://votre-crm.com/api/hooks/alerts/<token>` — l'adresse est affichée dans **Paramètres → 2 · Webhook Alertes**, avec boutons **Copier**, **Régénérer** (nouveau token, l'ancien est désactivé) et **Envoyer un test**.
- Corps JSON accepté : `{ "title", "message", "severity": "info|warning|critical", "type", "workflow", "contact_email", "contact_phone", "contact_id", "dedupe" }` — noms français acceptés (titre, niveau, priorité, téléphone…), accents et majuscules ignorés. Un **tableau** `[{…},{…}]` crée plusieurs alertes d'un coup.
- Si l'email ou le téléphone correspond à un client, l'alerte est **liée automatiquement à sa fiche** ; elle apparaît dans la cloche 🔔 et l'onglet Alertes avec le badge « n8n ».
- `GET` accepté aussi (test rapide depuis le navigateur), et l'ancienne variante avec clé Bearer `POST /api/hooks/alert` reste disponible.

## 3. API CRM : connecter n8n (et tout le reste)

La page Paramètres affiche l'**URL de base** et la **clé API** (`API_KEY` de Coolify) avec bouton « Afficher la clé ». Dans un nœud HTTP Request de n8n : URL de base + en-tête `Authorization: Bearer VOTRE_CLE` — la même clé lit et écrit tout (contacts, tâches, contrats, paiements, alertes, stats, export).

## 4. MCP CRM : vos agents IA travaillent dans le CRM

Nouveau serveur **MCP (Model Context Protocol)** intégré : `POST /mcp?token=VOTRE_CLE` (JSON-RPC 2.0, transport « streamable HTTP » sans état ; notifications → 202 ; GET → 405). L'adresse complète est copiable dans Paramètres — elle contient déjà la clé. Dans n8n : nœud **MCP Client** avec cette Server URL. Dans Claude / ChatGPT / LibreChat : connecteur personnalisé « MCP / HTTP ».

**15 outils** disponibles pour vos agents :

| Outil | Action |
|---|---|
| `list_contacts` / `get_contact` | chercher les clients, lire une fiche complète |
| `create_contact` / `update_contact` | créer / modifier un client (formation, entreprise, statut, commentaire…) |
| `add_note` | ajouter une note / activité (appel, WhatsApp, RDV…) |
| `list_tasks` / `create_task` / `update_task` | tâches : lister, créer, terminer |
| `list_contracts` / `list_payments` | contrats et paiements |
| `create_alert` / `list_alerts` | créer une alerte, lister les alertes |
| `get_stats` | compteurs du CRM (contacts, tâches dues, alertes non lues…) |
| `list_trackers` / `get_tracker_data` | suivis n8n et dernières statistiques archivées |

Chaque création/modification par un agent est tracée (chronologie du client + audit) et déclenche les notifications habituelles.

## 5. Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile` et `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable obligatoire. `ADMIN_USER`/`ADMIN_PASS` (connexion), `API_KEY` (clé API + token MCP, copiable depuis Paramètres).
3. Redéployez. Vérifiez `/health` : `{"ok":1,"db":"postgres|sqlite","redis":true|false}`.
4. **Aucune migration manuelle** : le token du webhook alertes est généré automatiquement au premier lancement et affiché dans Paramètres.

## 6. Variables Coolify (référence)

`ADMIN_USER` · `ADMIN_PASS` · `API_KEY` · `N8N_URL` · `N8N_API_KEY` · `N8N_WEBHOOK_URL` · `CHAT_WEBHOOK_URL` · `LIBRECHAT_URL` · `LIBRECHAT_API_KEY` · `AGENTS` · `ALERT_DAYS` · `POSTGRES_URL` · `REDIS_URL` · `REDIS_TTL` · `LOGO_URL` · `PUBLIC_URL` · `COMPANY` · `MEMORY_LIMIT`

## 7. Fichiers

| Fichier | Changements v4.1 |
|---|---|
| `server.mjs` | webhook public `/api/hooks/alerts/<token>` (objet ou tableau, noms de champs souples, liaison au client par email/téléphone), route `settings/alert-token` (régénération), serveur **MCP** `/mcp` (JSON-RPC 2.0 : initialize, tools/list, tools/call, 15 outils lecture/écriture, auth par token/Bearer/x-api-key), `/api/config` renvoie `alertsHookUrl`, `mcpUrl`, `apiBase`, `apiKey` |
| `index.html` | page **Paramètres** refaite : sommaire cliquable + 5 rubriques de connexion avec Copier/Régénérer/Test, clé API masquée avec « Afficher la clé », tableau des endpoints, liste des outils MCP ; onglet Contacts : bandeau renvoyant vers Paramètres ; onglet Consignes : champ URL déplacé vers Paramètres ; nouvelles fonctions `copyTxt`, `alTest`, `alRegen`, `akTog`, `botUrlSave` |
| `package.json` | version 4.1.0 |
| `Dockerfile` / `.dockerignore` / `package-lock.json` | inchangés |
