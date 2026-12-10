# CRM v2 — Modifications apportées

Version 2.0.0 du CRM (base : crm-appYACINE-main). Toutes les fonctions existantes sont conservées : pipeline, contacts, tâches, marketing, reporting, commerce, webhooks sortants, Assistant IA (n8n / LibreChat), Mémoire IA, Sites et apps.

---

## 1. Partie n8n — les 5 demandes

### 1.1 Sélection du workflow
Dans l'assistant « Nouveau suivi » (Dashboard n8n → Nouveau suivi), la liste déroulante **Workflow** liste tous les workflows de votre instance n8n (les inactifs sont marqués).

### 1.2 Liste déroulante pour choisir le nœud à surveiller
Le champ « Nœud à suivre » (simple saisie libre avant) est remplacé par une **vraie liste déroulante** :
- elle liste les nœuds détectés dans les dernières exécutions du workflow choisi, avec le **nombre d'éléments produits par chaque nœud** (ex. `Send email · 3 élément(s)`) ;
- un lien « Saisir un nom manuellement » permet quand même de taper un nom exact (nœud pas encore passé dans une exécution) ;
- dans le détail d'une exécution et dans la nouvelle table des nœuds, chaque ligne a un bouton « + Suivre » qui pré-remplit l'assistant.

### 1.3 Affichage du nombre d'éléments détectés pour chaque nœud
- **Nouveau endpoint** : `GET /api/n8n/nodes?workflowId=…` — analyse les 25 dernières exécutions avec données et renvoie, par nœud : éléments de la dernière exécution, maximum, moyenne, nombre d'exécutions vues, nombre d'erreurs et le dernier message d'erreur.
- **Nouvelle carte** « Nœuds et éléments détectés » dans la page de chaque workflow (Dashboard n8n → cliquer sur un workflow).
- Les puces de nœuds dans le détail d'une exécution affichaient déjà le compteur : c'est conservé.

### 1.4 Sélection des données à extraire
Conservée et légèrement améliorée : cases à cocher par champ (avec libellé et agrégat : Afficher / Répartition / Somme / Moyenne / Compter), filtre de recherche, raccourci « Emailing », ajout manuel de chemin (`data.status`…). Les compteurs d'éléments aident maintenant à choisir le bon nœud avant de sélectionner les champs.

### 1.5 Conservation des statistiques d'exécution et des résultats du nœud
**Nouveau système d'archivage en base** (table `tracker_snapshots`) :
- à chaque consultation d'un onglet de suivi, les statistiques (exécutions, succès, erreurs, éléments), le graphe 14 jours, les agrégats et jusqu'à **500 lignes de résultats** sont archivés automatiquement (limité à 1 archivage / minute pour éviter les doublons) ;
- bouton **« Archiver »** sur chaque onglet de suivi pour forcer une capture immédiate ;
- **« Historique archivé »** en bas de la page : liste des captures avec leurs stats, bouton **Voir** (KPIs + graphe + tableau des résultats conservés) et suppression ;
- rétention : les **40 derniers archivages** par suivi sont conservés ;
- endpoint : `GET /api/trackers/:id/snapshots`, `GET /api/trackers/:id/snapshots/:sid`, `DELETE /api/trackers/:id/snapshots/:sid` ;
- les archivages sont inclus dans la sauvegarde `GET /api/export` (section `snapshots`, métadonnées).

> Rappel : pour que les données par nœud existent, le workflow doit avoir **Settings → Save execution data = Save all data** (sinon n8n n'enregistre rien).

---

## 2. Base de données permanente — PostgreSQL (mémoire durable)

L'application utilise par défaut SQLite (fichier `/data/crm.db`, conservé par le volume Docker). Pour une **mémoire permanente et partagée** (contacts, conversations IA des agents, suivis n8n, archivages, réglages), définissez une variable d'environnement :

| Variable | Exemple |
|---|---|
| `POSTGRES_URL` (ou `DATABASE_URL`) | `postgres://user:pass@hote:5432/crm` |

- Au démarrage, l'app crée automatiquement toutes les tables dans PostgreSQL (`CREATE TABLE IF NOT EXISTS`) — aucune migration manuelle.
- La connexion est réessayée 10 fois (30 s) avant d'échouer avec un message clair dans les logs.
- SSL activé automatiquement si l'URL contient `sslmode=require` (Neon, Supabase, Railway…).
- Sans `POSTGRES_URL`, tout fonctionne comme avant sur SQLite.
- **Attention** : si vous passez de SQLite à PostgreSQL, les anciennes données du fichier SQLite ne sont pas copiées automatiquement. Exportez-les d'abord via `GET /api/export` si besoin de les réinjecter.
- L'état réel est visible dans **Paramètres → Mémoire permanente** (badge « PostgreSQL connecté » / « SQLite (volume /data) »).

### Cache Redis (optionnel, accélère le dashboard n8n)
| Variable | Exemple | Rôle |
|---|---|---|
| `REDIS_URL` | `redis://hote:6379` | cache les réponses n8n (vue d'ensemble, workflows, exécutions) |
| `REDIS_TTL` | `30` (secondes) | durée du cache (défaut 30) |

Redis n'est utilisé que comme cache : la persistance reste en PostgreSQL/SQLite. Si Redis est injoignable au démarrage, l'app démarre quand même (message dans les logs).

---

## 3. Logo — où le mettre ?

Le logo est affiché à **3 endroits** :
1. **barre latérale**, en haut à gauche (à côté du nom de l'entreprise) ;
2. **favicon** de l'onglet navigateur ;
3. **en-tête des devis/factures** imprimées.

Deux façons de le définir :
- **Paramètres → « Logo et identité »** : collez une URL (`https://…/logo.png`) ou **téléversez une image** (redimensionnée à 180 px et stockée en base de données, table `settings`) puis « Enregistrer ». Bouton « Retirer » pour supprimer.
- ou variable d'environnement **`LOGO_URL`** (utilisée si aucun logo n'est réglé dans Paramètres).

Le nom d'entreprise affiché (`COMPANY`) reste prioritaire sur la variable d'env si réglé dans Paramètres.

---

## 4. Design et animations

- **Transitions de page** : les cartes et KPIs apparaissent en cascade (fondu + glissement).
- **Compteurs animés** : les valeurs des KPI montent en douceur à l'ouverture d'une page.
- **Survol** : les cartes et KPI se soulèvent légèrement ; les boutons s'écrasent subtilement au clic.
- **Boutons primaires** en dégradé indigo.
- **Toasts** de confirmation (coin bas-droit) : archivage, logo enregistré.
- **Thème clair/sombre** avec transition douce des couleurs.
- **Barres de défilement** fines et arrondies (sidebar, tableaux, dialogs, chat).
- Respect de `prefers-reduced-motion` : toutes les animations sont désactivées si l'utilisateur les a désactivées dans son OS.
- **Correctif bonus** : dans l'assistant de suivi, la liste des champs était déformée (chaque champ occupait toute la largeur à cause de la règle `#dc input{width:100%}` qui écrasait les largeurs prévues) — corrigé.

---

## 5. Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `Dockerfile`, `.dockerignore` par ceux de ce dossier (le zip est prêt à l'emploi).
2. Le Dockerfile installe maintenant les dépendances (`pg`, `redis`) au build — rien à faire de plus.
3. Variables d'environnement **nouvelles (toutes optionnelles)** : `POSTGRES_URL`, `REDIS_URL`, `REDIS_TTL`, `LOGO_URL`. Les anciennes (`API_KEY`, `N8N_URL`, `N8N_API_KEY`, `N8N_WEBHOOK_URL`, `CHAT_WEBHOOK_URL`, `LIBRECHAT_URL`, `LIBRECHAT_API_KEY`, `AGENTS`, `COMPANY`, `MEMORY_LIMIT`, `PUBLIC_URL`) n'ont pas changé.
4. Redéployez. Vérifiez `/health` qui renvoie `{"ok":1,"db":"postgres|sqlite","redis":true|false}`.

## 6. Fichiers modifiés

| Fichier | Changements |
|---|---|
| `server.mjs` | couche de base de données SQLite **et** PostgreSQL, cache Redis, endpoint `/api/n8n/nodes`, archivages `tracker_snapshots`, branding `settings`, requêtes 100 % compatibles des deux dialectes |
| `index.html` | liste déroulante des nœuds, table « Nœuds et éléments détectés », historique archivé + dialogs, logo/favicon/facture, cartes Paramètres, animations, correctif CSS |
| `package.json` | version 2.0.0, dépendances `pg` et `redis` |
| `Dockerfile` | installation des dépendances npm au build |
| `.dockerignore` | inclut `package.json` / `package-lock.json` au contexte de build |

## 7. Optimisations de performance — corrections du 10 décembre

Cinq corrections pour accélérer les échanges avec les API n8n et LibreChat (lentes en production) :

1. **Cache mémoire toujours actif** — avant, sans Redis configuré, il n'y avait **aucun cache** : chaque affichage du dashboard n8n re-téléchargeait jusqu'à 1 000 workflows + 750 exécutions. Désormais un cache mémoire (avec ou sans Redis) sert les réponses pendant leur durée de vie : 2e appel mesuré à 3 ms au lieu de 49 ms, et zéro requête vers n8n.
2. **Trackers : plus de re-consultation de n8n inutile** — à chaque ouverture d'un onglet de suivi, le serveur re-interrogeait n8n (jusqu'à 100 exécutions avec données complètes) **avant même** de vérifier que l'archive était fraîche. Maintenant : si le dernier archivage date de moins de 60 s, il est servi directement depuis la base ; bouton « Archiver » (force=1) pour rafraîchir à la demande.
3. **Volumes réduits** — l'aperçu n8n limite à 250 workflows / 300 exécutions (suffisant pour les graphes 14 jours), la table des nœuds analyse 12 exécutions au lieu de 25 : payloads divisés par 2 à 3.
4. **Timeout 10 s sur le webhook sortant** — si n8n ne répond pas, les logs de webhook n'attendent plus indéfiniment.
5. **Recommandations de configuration Coolify** (aucun code) :
   - si n8n tourne **sur le même serveur Coolify**, mettez `N8N_URL=http://n8n:5678` (ou le nom du conteneur n8n sur le réseau Docker `coolify`) au lieu de l'URL publique : pas de DNS public, pas de TLS, pas de trajet internet ;
   - ajoutez Redis (`REDIS_URL`) pour partager le cache entre redémarrages ;
   - la lenteur « ressentie » de l'Assistant IA est le temps de génération du modèle (réponses non streamées) : c'est normal que la réponse arrive d'un bloc à la fin.
