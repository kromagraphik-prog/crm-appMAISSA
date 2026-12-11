# CRM v3.2 — Modifications apportées

Version 3.2.0, construite sur la v3.1. Toutes les fonctions sont conservées (contacts, tâches, alertes, contrats, paiements, dashboard n8n, suivis avec archivage, webhooks, Assistant IA, Mémoire IA, PostgreSQL/Redis).

Cette version apporte : **écran de connexion admin**, **chat IA minimaliste**, **wizard « Nouveau suivi » lisible en mode sombre** et **n8n instantané**.

---

## 1. Connexion admin + mot de passe (nouveau)

- **Écran de connexion** affiché avant d'accéder au CRM : identifiant + mot de passe, carte blanche sur fond bleu nuit, icône cadenas, message d'erreur clair, bouton « Se connecter ».
- **Variables Coolify** : `ADMIN_USER` (défaut `admin`) et `ADMIN_PASS` (défaut `admin` — définissez `ADMIN_PASS` pour choisir votre mot de passe, un avertissement s'affiche dans les logs tant qu'il n'est pas défini).
- **Session 30 jours** : cookie `HttpOnly` signé (HMAC-SHA256), pas de reconnexion à chaque visite.
- **Bouton Déconnexion** en bas de la barre latérale (sous « Mode sombre »).
- **n8n et LibreChat continuent d'utiliser la clé `API_KEY`** (en-tête `Authorization: Bearer …` ou `?key=…`) — aucun changement côté automatisations.
- Fini la boîte « Clé API du CRM » (prompt navigateur) : l'authentification est gérée par la page de connexion.

## 2. Chat IA minimaliste et professionnel

- **Plus d'avatars ni de gros blocs violets** : vos messages sont des bulles discrètes à droite (fond indigo très léger), les réponses de l'assistant sont en texte libre, avec un libellé discret en majuscules et un bouton « Copier ».
- **Indicateur d'attente** : points animés + **chronomètre « X s »** pendant que le workflow n8n exécute sa logique — on sait que ça travaille, plus d'écran figé.
- Welcome screen épuré : icône encadrée, une phrase, 3 suggestions.
- Champ de saisie arrondi, bouton d'envoi sombre discret, streaming conservé avec LibreChat.
- Markdown conservé (gras, listes, code), rendu vérifié en mode clair et sombre.

## 3. Wizard « Nouveau suivi » : lisible en toutes circonstances

- Correction du problème **« écriture noire sur fond bleu foncé »** : couleurs explicites garanties (`--tx`) sur toute la fenêtre — titre, cartes, tableaux, chips, champs. Vérifié en mode clair **et** sombre.
- Nouvelle mise en page du récapitulatif après choix du workflow : en-tête avec icône + statut du workflow, sections **« Exécutions »** (4 compteurs) puis **« Résultat du workflow (output) »** (tableau), champs à suivre, nom du suivi, un seul bouton « Créer le suivi ».
- Balise `color-scheme` ajoutée : les navigateurs qui forcent un thème sombre ne dégradent plus les couleurs de l'interface (l'application gère elle-même son thème).

## 4. n8n instantané (plus d'attente de plusieurs secondes)

- **Stale-while-revalidate** sur tous les caches n8n : dès qu'une donnée (même périmée) existe, elle est servie **immédiatement** et rafraîchie en arrière-plan. La 2e consultation est toujours instantanée.
- **Préchauffage automatique** : le tableau de bord et la liste des workflows sont rafraîchis toutes les 45 s en arrière-plan — la première ouverture de la journée est rapide aussi.
- **Résumé de workflow (`/api/n8n/summary`)** : les 2 appels n8n partent **en parallèle**, la donnée lourde (payloads d'exécution) est limitée à 2 exécutions, cache porté à 120 s.
- **Suivis (`/trackers/:id/data`)** : le snapshot du jour est servi **instantanément** ; n8n est re-interrogé en arrière-plan si les données datent de plus de 45 s (plus d'attente de 7 s devant la page).

## 5. Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile` et `.dockerignore` inchangés).
2. **Nouvelles variables** (section sécurité) : `ADMIN_USER` et `ADMIN_PASS` — recommandé de définir `ADMIN_PASS`.
3. Redéployez. Vérifiez `/health` : `{"ok":1,"db":"postgres|sqlite","redis":true|false}`.
4. Aucune migration : les tables existantes sont conservées.

## 6. Variables Coolify (référence)

`ADMIN_USER` · `ADMIN_PASS` · `API_KEY` · `N8N_URL` · `N8N_API_KEY` · `N8N_WEBHOOK_URL` · `CHAT_WEBHOOK_URL` · `LIBRECHAT_URL` · `LIBRECHAT_API_KEY` · `AGENTS` · `ALERT_DAYS` · `POSTGRES_URL` · `REDIS_URL` · `REDIS_TTL` · `LOGO_URL` · `PUBLIC_URL` · `COMPANY` · `MEMORY_LIMIT`

## 7. Fichiers

| Fichier | Changements v3.2 |
|---|---|
| `server.mjs` | auth admin (login/logout, cookie signé 30 j), page de connexion, protection API (session **ou** clé API), cache SWR, préchauffage 45 s, `wfSummary` parallélisé, snapshot de suivi servi instantanément |
| `index.html` | page de connexion designée côté serveur, plus de prompt de clé API, bouton Déconnexion, chat IA minimaliste + chrono d'attente, wizard récapitulatif redessiné, contraste garanti (clair + sombre), `meta color-scheme` |
| `package.json` | version 3.2.0 |
| `Dockerfile` / `.dockerignore` / `package-lock.json` | inchangés |
