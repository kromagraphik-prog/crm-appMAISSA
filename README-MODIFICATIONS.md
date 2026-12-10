# CRM v3.1 — Modifications apportées

Version 3.1.0, construite sur la v3.0.0 (toutes les fonctions v2/v3 sont conservées : contacts, tâches, dashboard n8n, alertes et notifications, suivis avec archivage, webhooks sortants, Assistant IA, Mémoire IA, contrats, paiements, logo, mode sombre, PostgreSQL/Redis).

Cette version corrige les bugs signalés et **simplifie complètement le choix et la consultation d'un workflow**.

---

## 1. « Nouveau suivi » : instantané (bug de lenteur corrigé)

Avant : le clic sur « Nouveau suivi » rechargeait workflows + schéma + statistiques de nœuds à chaque ouverture, sans cache → plusieurs secondes d'attente, parfois une erreur.

Maintenant :

- **Nouvel endpoint `GET /api/n8n/summary?workflowId=…`** : un seul appel renvoie tout ce qu'il faut (compteurs d'exécutions, réussite, erreurs, durée moyenne, dernières exécutions et **output de la dernière exécution réussie**).
- **Cache mémoire 60 s** sur `summary`, `schema` et `nodes` (en plus du cache existant workflows/overview/exécutions) : la deuxième ouverture est immédiate.
- **Agent HTTP keep-alive (`undici`)** : les connexions vers n8n sont réutilisées, fini le handshake TCP/TLS à chaque appel pendant la pagination.
- Le navigateur affiche un squelette de chargement propre pendant l'appel, plus de blocage de l'interface.

## 2. Choix du workflow simplifié (2 clics, 1 bouton)

L'assistant « Nouveau suivi » est passé d'un long formulaire à 3 étapes à un parcours de **2 écrans** :

1. **Liste des workflows** — cartes cliquables (une par workflow), champ de recherche instantané, badge Actif/Inactif. Un seul clic sur une carte.
2. **Résumé du workflow choisi** — exactement les 2 informations demandées :
   - **Nombre d'exécutions** : exécutions, taux de réussite, erreurs, durée moyenne (cartes KPI) ;
   - **Résultat du workflow (output)** : tableau des données produites par la dernière exécution réussie (nœud final, nombre d'éléments, date).
   
   En dessous, facultatif : sélection des champs à suivre (puces cliquables) et nom du suivi. Un seul bouton « Créer le suivi ».

« Changer de workflow » ramène à la liste en un clic. Aucun champ technique à remplir (nœud détecté automatiquement).

## 3. Bugs corrigés

- **Hash `#suivi/…` orphelin** : si un suivi a été supprimé, l'ouverture d'un ancien lien ne bloque plus l'application — navigation ramenée vers l'onglet Automatisation avec un message clair (« Ce suivi n'existe plus »).
- **Erreurs n8n silencieuses** : les échecs d'appel n8n dans le wizard affichent désormais une carte d'erreur explicite au lieu d'un écran vide.
- **Doublons de sessions IA** : l'onglet Mémoire IA et la fiche client regroupent correctement les conversations (nouveau regroupement par session côté serveur).
- **`node --check` sans erreur**, balises `<script>` équilibrées, HTML complet vérifié (doctype → `</html>`).

## 4. Ce qui ne change pas

- Aucune migration de base de données : vos données v3 restent telles quelles.
- `Dockerfile` et `.dockerignore` inchangés.
- Déploiement Coolify identique : remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` puis redéployez. Vérifiez `/health`.

## 5. Fichiers

| Fichier | Changements v3.1 |
|---|---|
| `server.mjs` | fonction `wfSummary` (compteurs + output dernière exécution réussie), endpoint `/api/n8n/summary`, cache 60 s sur schema/nodes/summary, agent keep-alive undici, regroupement sessions IA |
| `index.html` | assistant « Nouveau suivi » redessiné (cartes de workflows → résumé exécutions + output), recherche instantanée, squelettes de chargement, gestion des suivis supprimés, cartes d'erreur explicites |
| `package.json` | version 3.1.0 |
| `package-lock.json` / `Dockerfile` / `.dockerignore` | inchangés |

## 6. Rappel déploiement (Coolify)

1. Remplacez les 4 fichiers par ceux de ce dossier.
2. Variables inchangées : `API_KEY` · `N8N_URL` · `N8N_API_KEY` · `N8N_WEBHOOK_URL` · `CHAT_WEBHOOK_URL` · `LIBRECHAT_URL` · `LIBRECHAT_API_KEY` · `AGENTS` · `ALERT_DAYS` · `POSTGRES_URL` · `REDIS_URL` · `REDIS_TTL` · `LOGO_URL` · `PUBLIC_URL` · `COMPANY` · `MEMORY_LIMIT`.
3. Si n8n est sur le même serveur Coolify, gardez `N8N_URL=http://n8n:5678` (URL interne Docker) : c'est le plus rapide.
4. Redéployez, vérifiez `/health` : `{"ok":1,"db":"postgres|sqlite","redis":true|false}`.
