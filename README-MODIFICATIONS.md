# CRM v4.0 — Modifications apportées

Version 4.0.0, construite sur la v3.2. Toutes les fonctions sont conservées (connexion admin, contacts, tâches, alertes, contrats, paiements, dashboard n8n, suivis avec archivage, Assistant IA, Mémoire IA, PostgreSQL/Redis).

Cette version apporte : **fenêtres de création centrées au milieu de l'écran avec un nouveau design**, **chat IA refait entièrement (type GLM) avec changement d'agent**, **contacts enrichis (formation, entreprise, statut, commentaire) + lien webhook pour connecter votre formulaire**, et **« Consignes du chatbot »** à la place de « Webhooks sortants ».

---

## 1. Fenêtres de création : centrées et redessinées

- **Corrigé le vrai bug** : le reset CSS global (`* { margin: 0 }`) supprimait le centrage automatique des fenêtres — elles s'ouvraient donc **en haut à gauche**. La règle `margin: auto` + `inset: 0` est maintenant explicite : **toutes les fenêtres (contact, tâche, contrat, paiement, suivi workflow, exécution, archivage) s'ouvrent au milieu de l'écran**, avec un fond assombri flouté derrière.
- **Nouveau design des formulaires** : en-tête avec titre, sous-titre et bouton fermer (X), champs plus grands et arrondis, en-tête qui reste visible quand la fenêtre défile, boutons « Annuler / Enregistrer » propres, légère animation d'ouverture.
- La fenêtre « Nouveau suivi » (wizard 2 étapes) hérite du même centrage et du même design.

## 2. Chat IA refait entièrement — type GLM

- **Barre latérale gauche** : bouton « + Nouvelle conversation » puis la liste des conversations enregistrées de l'agent actuel (aperçu du dernier message, nombre de messages, date). Cliquez sur une conversation pour la rouvrir.
- **Sélecteur d'agent en haut du chat** (comme le sélecteur de modèle de GLM) : changez d'agent d'un clic, l'historique et les conversations de cet agent s'affichent.
- **Messages** : vos messages en bulle colorée à droite, réponses de l'assistant en texte libre à gauche avec bouton « Copier », indicateur d'attente animé + chronomètre, Markdown conservé (gras, listes, code).
- **Zone de saisie arrondie** en bas avec bouton d'envoi, Entrée pour envoyer, Maj+Entrée pour une nouvelle ligne.
- Mode clair et mode sombre vérifiés. Sur mobile, la barre latérale se masque et le sélecteur d'agent reste accessible en haut.

## 3. Contacts enrichis + connexion de votre formulaire

- **Nouveaux champs** : `Formation souhaitée`, `Entreprise` (ancien champ Société), `Statut` et `Commentaire`. Le formulaire de création/modification les propose tous.
- **Statut visible et modifiable directement dans le tableau** (menu déroulant : Nouveau / Contacté / Qualifié / Client / Perdu) et affiché sur la fiche du contact.
- **Barre « Connecter mon formulaire »** en haut de l'onglet Contacts :
  - une **adresse URL unique** (ex. `https://votre-crm.com/api/hooks/contact/abc123…`) s'affiche, avec boutons **Copier** et **Régénérer** ;
  - collez cette adresse dans le webhook de votre formulaire (site web, n8n, Google Forms, Make…) : **chaque inscription crée automatiquement le contact** dans le CRM, avec une notification et une entrée dans la chronologie du client ;
  - le webhook accepte le JSON et les formulaires web classiques, et comprend les noms de champs les plus courants, en français et sans souci d'accents/majuscules : `nom / prénom / name`, `email / mail`, `téléphone / tel / mobile`, `formation / formation_souhaitee / cursus`, `entreprise / société / company`, `statut`, `commentaire / message`, `source / campagne`. Il suffit d'envoyer un nom, un email ou un téléphone.
  - « Régénérer » fabrique une nouvelle adresse et rend l'ancienne inutilisable (utile si l'adresse a fuité).
- La recherche dans Contacts trouve aussi dans la formation et le commentaire.

## 4. « Consignes du chatbot » remplace « Webhooks sortants »

La rubrique « Webhooks sortants » (journal technique des événements CRM vers n8n) n'était pas compréhensible. Elle devient **« Consignes du chatbot »**, l'endroit où vous pilotez votre assistant :

- **Grande zone de texte « Comment le chatbot doit parler à vos clients »** : ton, politesse, présentation de vos formations et prix, réponses aux questions fréquentes, quoi faire quand un client veut s'inscrire…
- **« Enregistrer les consignes »** : elles sont stockées dans le CRM et **envoyées automatiquement avec chaque message du chat** (payload `consignes` vers le webhook n8n, ou message `system` vers LibreChat) — le chatbot respecte vos règles sans toucher au workflow.
- **« Envoyer au chatbot »** : pousse immédiatement les consignes vers votre chatbot (webhook de la section « Connexion du chatbot », ou la variable `CHAT_WEBHOOK_URL`). Idéal pour les bots hébergés ailleurs (n8n, Make, WhatsApp…).
- **« Connexion du chatbot »** : champ URL du webhook qui reçoit les consignes (laisser vide pour utiliser `CHAT_WEBHOOK_URL`).
- **Journal des envois** conservé en bas de page (historique technique des événements sortants, avec bouton « Relancer » et « Test »).

## 5. Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile` et `.dockerignore` inchangés).
2. **Variables** : `ADMIN_USER` et `ADMIN_PASS` (connexion), et si besoin `CHAT_WEBHOOK_URL` (consignes par défaut du chatbot). Aucune nouvelle variable obligatoire.
3. Redéployez. Vérifiez `/health` : `{"ok":1,"db":"postgres|sqlite","redis":true|false}`.
4. **Aucune migration manuelle** : les colonnes `formation`, `statut`, `commentaire` sont ajoutées automatiquement aux contacts existants, et le lien du formulaire est généré au premier lancement.

## 6. Variables Coolify (référence)

`ADMIN_USER` · `ADMIN_PASS` · `API_KEY` · `N8N_URL` · `N8N_API_KEY` · `N8N_WEBHOOK_URL` · `CHAT_WEBHOOK_URL` · `LIBRECHAT_URL` · `LIBRECHAT_API_KEY` · `AGENTS` · `ALERT_DAYS` · `POSTGRES_URL` · `REDIS_URL` · `REDIS_TTL` · `LOGO_URL` · `PUBLIC_URL` · `COMPANY` · `MEMORY_LIMIT`

## 7. Fichiers

| Fichier | Changements v4.0 |
|---|---|
| `server.mjs` | colonnes contacts `formation/statut/commentaire` (+ migration auto), webhook public `/api/hooks/contact/<token>` (JSON ou formulaire, mapping souple des champs), routes `/api/settings` (consignes + URL chatbot + régénération token), `/api/chatbot/push` (envoi des consignes), consignes injectées dans le chat (webhook n8n + LibreChat), `/api/config` renvoie `contactHookUrl` absolu et `botUrl` |
| `index.html` | fenêtres centrées (`margin:auto`) + modales redessinées (`dhead`/`dbody`), chat type GLM (sidebar conversations, sélecteur d'agent, nouvelle conversation), contacts : barre « Connecter mon formulaire », tableau avec formation/entreprise/statut/commentaire, statut modifiable en ligne, section « Consignes du chatbot », formulaire contact complet, préchauffe de la liste des workflows au démarrage |
| `package.json` | version 4.0.0 |
| `Dockerfile` / `.dockerignore` / `package-lock.json` | inchangés |
