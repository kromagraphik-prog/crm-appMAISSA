# CRM v3 — Modifications apportées

Version 3.0.0. Toutes les fonctions v2 sont conservées : contacts, tâches, dashboard n8n (workflows, exécutions, nœuds), suivis avec archivage, webhooks sortants, Assistant IA, Mémoire IA, Sites et apps, logo, mode sombre, PostgreSQL/Redis.

---

## 1. Opportunités supprimées → remplacées par Alertes et notifications

L'onglet « Opportunités » (pipeline) disparaît. À sa place :

- **Onglet Alertes** dans la navigation (section « Vigilance ») : filtres Non lues / Critiques / Toutes / Résolues, cartes colorées par sévérité (Critique = rouge, Avertissement = orange, Info = bleu), actions Marquer comme lu / Résoudre / Supprimer, bouton « Tout marquer comme lu ».
- **Cloche de notifications 🔔** en haut de chaque page : compteur de non-lues en badge (sidebar + cloche), liste déroulante des dernières alertes, toast qui apparaît dès qu'une nouvelle alerte arrive, rafraîchissement automatique toutes les 30 s.
- **Sources d'alertes** :
  1. **Workflows n8n** — vos workflows poussent une alerte via `POST /api/hooks/alert` (voir §6). Exemple : workflow en échec, relance impossible, email en bounce.
  2. **Retards de paiement** — détectés automatiquement (échéance dépassée, non payé).
  3. **Contrats / assurances à expiration** — détectés automatiquement dans les `ALERT_DAYS` jours (défaut 15) avant l'échéance, puis « expiré ».
  4. **Tâches à échéance** — une tâche dont la date arrive (ou est dépassée) déclenche une notification.
- Chaque alerte peut être **liée à un client** (recherche automatique par email ou téléphone dans le webhook n8n).

## 2. Fiche client « bien fournie » : historique complet

En cliquant sur un client : dossier complet avec avatar (initiales), tags, coordonnées, « En bref » (compteurs tâches/alertes/contrats/paiements), conversations IA liées (par session, email ou téléphone), et 5 onglets :

- **Historique complet** — chronologie unifiée de TOUTES les actions : créations, modifications, suppressions (journal `audit_log` automatique), notes, appels, alertes reçues, contrats, paiements, tâches. Chaque ligne : icône par type, détail, date.
- **Tâches** — cochables directement.
- **Alertes** — celles du client.
- **Contrats** — avec statut calculé (Actif / Expire dans X j / Expiré).
- **Paiements** — avec statut et montants.

Le journal d'actions est enregistré automatiquement à chaque création/modification/suppression via l'API (y compris les leads venant de n8n).

## 3. Tâches programmées + notification

- Bouton « Programmer » : titre, client, **date d'échéance**.
- Quand la date arrive (ou est dépassée), une notification 🔔 est créée automatiquement (une seule fois par tâche et par date, pas de doublons).
- La page Tâches affiche un bandeau rouge si des tâches sont en retard.

## 4. Marketing, Reporting, Commerce supprimés

Les onglets Marketing (campagnes), Reporting et Commerce (devis/factures) sont retirés de la navigation, des vues et de l'API. Les tables correspondantes restent dans la base (aucune perte de données) mais ne sont plus utilisées. Le tableau de bord d'accueil les remplace : KPIs (contacts, tâches à traiter, alertes non lues, retards/échéances), alertes récentes, à faire aujourd'hui, état n8n, activité récente, et actions rapides (Contact, Tâche, Contrat, Paiement).

## 5. Automatisation : nouveau design professionnel

- **Tableau de bord n8n** : pastille d'état de connexion (« ● Connecté » + hôte), KPIs (workflows actifs, exécutions, taux de succès, erreurs), graphe 14 jours, carte « Mes suivis », table des workflows avec points d'état, barres de réussite, durée moyenne, recherche instantanée.
- **Assistant de suivi en 3 étapes** (au lieu d'un long formulaire) :
  1. **Workflow & nœud** — workflow, nœud (avec compteurs d'éléments), « une ligne par élément/exécution » en cartes radio, exécutions analysées ;
  2. **Champs à extraire** — liste des chemins détectés avec exemple de valeur, libellé et agrégat (pré-sélection intelligente : un champ « montant » → Somme, un champ « status » → Répartition), filtre, préréglage « Emailing », ajout manuel ;
  3. **Finaliser** — récapitulatif complet avant enregistrement.

## 6. Chat IA redessiné (façon Claude) + STREAMING

- **Design** : messages centrés (820 px), bulles utilisateur à droite en violet, réponses de l'assistant avec avatar dégradé, rendu markdown (gras, listes, code, titres), bouton « Copier » sur chaque réponse, écran d'accueil avec suggestions, champ de saisie arrondi avec focus violet, Entrée pour envoyer / Maj+Entrée pour un saut de ligne.
- **Streaming (le gros changement vitesse)** : avec LibreChat, la réponse s'affiche **mot par mot au fil de la génération** (SSE) au lieu d'attendre la fin — la latence perçue chute de « tout le temps de génération » à « quelques centaines de millisecondes ». Le curseur clignotant montre la progression. Avec le webhook n8n, la réponse reste en un bloc (le workflow répond à la fin de sa logique).
- La conversation reste sauvegardée en base (mémoire IA) et l'historique est rechargé à l'ouverture.

## 7. Optimisations de vitesse n8n / API (suite v2.0.1)

- **Agent HTTP keep-alive** (`undici`) : les connexions TCP/TLS vers n8n et LibreChat sont réutilisées entre les requêtes (fini le handshake à chaque appel, surtout pendant la pagination).
- **Compression gzip** : index.html (102 Ko → ~31 Ko) et toutes les réponses API > 1 Ko sont compressées.
- **Cache mémoire + Redis** (v2, conservé) : le dashboard n8n ne re-télécharge pas les workflows/exécutions à chaque clic.
- **Rappel configuration** : si n8n est sur le même serveur Coolify, utilisez l'URL interne Docker (`http://n8n:5678`) dans `N8N_URL` — pas de DNS public ni de TLS = beaucoup plus rapide.

## 8. Nouveautés CRM

- **Contrats et assurances** : client, type (Auto, Habitation, Santé, Vie, RC Pro, Voyage), assureur, référence, prime annuelle, dates début/échéance, statut. Badge intelligent : « Expire dans 8 j » (orange) ou « Expiré le … » (rouge) → alerte automatique.
- **Paiements** : libellé, client, contrat lié, montant, échéance, méthode, changement de statut en un clic (le « Payé » enregistre la date). Retard → alerte automatique critique.
- **Tableau de bord d'accueil** tout-en-un (voir §4).
- **Endpoint statistiques** `GET /api/stats` : contacts, tâches dues, alertes non lues, contrats à échéance, retards de paiement (utilisable par n8n et LibreChat).

## 9. Webhook alertes : comment pousser une alerte depuis n8n

Nœud **HTTP Request** dans votre workflow :

```
Méthode : POST
URL      : https://VOTRE-CRM/api/hooks/alert
En-tête  : Authorization: Bearer VOTRE_CLE_API
Corps    :
{
  "title": "Paiement en retard",
  "message": "Facture FAC-2026-001 — 25 000 DA",
  "severity": "critical",          // info | warning | critical
  "type": "payment",               // workflow | payment | contract | task | lead
  "contact_email": "client@mail.com"  // optionnel : lie l'alerte au client
}
```

- Sans en-tête : `?key=VOTRE_CLE_API` en query.
- Plusieurs alertes d'un coup : envoyez un tableau `[{...},{...}]`.
- Anti-doublons : champ `dedupe` optionnel (ex. `"wf-12-err"` : la même clé non résolue ne crée pas de 2e alerte).
- Événement sortant correspondant : `alert.created` est émis vers `N8N_WEBHOOK_URL`.

## 10. Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (Dockerfile et .dockerignore inchangés).
2. **Nouvelle variable optionnelle** : `ALERT_DAYS` (défaut 15) — fenêtre d'alerte des contrats.
3. Nouvelle dépendance : `undici` (installée automatiquement au build Docker).
4. Redéployez. Vérifiez `/health` : `{"ok":1,"db":"postgres|sqlite","redis":true|false}`.
5. **Migration** : aucune action requise — les nouvelles tables (`alerts`, `audit_log`, `contracts`, `payments`) sont créées automatiquement au démarrage, vos contacts/tâches/conversations/suivis existants sont conservés. Les anciennes tables opportunités/campagnes/factures restent en place sans gêner.

## 11. Variables Coolify (référence)

`API_KEY` · `N8N_URL` · `N8N_API_KEY` · `N8N_WEBHOOK_URL` · `CHAT_WEBHOOK_URL` · `LIBRECHAT_URL` · `LIBRECHAT_API_KEY` · `AGENTS` (Nom=agent_id;…) · `ALERT_DAYS` · `POSTGRES_URL` · `REDIS_URL` · `REDIS_TTL` · `LOGO_URL` · `PUBLIC_URL` · `COMPANY` · `MEMORY_LIMIT`

## 12. Fichiers

| Fichier | Changements |
|---|---|
| `server.mjs` | alertes + notifications + scan automatique (tâches/contrats/paiements), webhook entrant `/api/hooks/alert`, journal `audit_log`, historique contact, tables `contracts`/`payments`, streaming SSE LibreChat, agent keep-alive undici, gzip, stats v3, leads simplifiés (sans opportunités), suppression routes marketing/reporting/commerce/opportunités |
| `index.html` | navigation refonte (Alertes/Contrats/Paiements), cloche + badge + toasts, page Alertes, fiche client 5 onglets + chronologie, contrats/paiements, accueil v3, dashboard n8n redessiné, wizard 3 étapes, chat façon Claude avec streaming + markdown, responsive vérifié (375 px → desktop) |
| `package.json` | version 3.0.0, dépendance `undici` |
| `Dockerfile` / `.dockerignore` | inchangés (v2) |
