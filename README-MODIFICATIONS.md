# CRM v4.8 — Modifications apportées

Version 4.8.0, construite sur la v4.7 (design « SaaS UI kit »). **Toutes les fonctions existantes sont conservées** — cette version ajoute une nouvelle rubrique : **Email**.

## La nouvelle rubrique Email

Placée dans la barre latérale **entre « Dashboard n8n » et « Consignes du chatbot »** (section Automatisation), avec un **badge indigo** du nombre d'emails non lus.

- **Lecture de votre boîte de réception** : le serveur du CRM se connecte lui-même à votre messagerie en **POP3** — aucune dépendance ajoutée, le client est écrit avec les modules natifs de Node (tls/net). Presets d'un clic : **Gmail, Outlook/Office 365, OVH, Orange, Free, La Poste, Yahoo, iCloud** (serveur et port préremplis), ou serveur personnalisé.
- **Surveillance automatique** : vérification **toutes les 60 secondes** (réglable via la variable `MAIL_POLL`, minimum 30 s) + bouton **« Vérifier maintenant »**.
- **Alerte à l'arrivée d'un email** : dès qu'un nouveau message arrive, le CRM crée une alerte de type « Email reçu » → **toast 🔔 immédiat**, **cloche de notifications**, **badge « Email »** dans le menu et apparition dans l'onglet **Alertes** (filtres existants conservés).
- **Boîte de réception façon messagerie** : liste avec point indigo pour les non-lus, avatar de l'expéditeur, sujet, aperçu du message, date relative ; **recherche** (expéditeur, sujet, contenu) ; clic pour lire le message complet dans une fenêtre ; marquer lu / non lu ; supprimer ; « Tout marquer comme lu ».
- **Réglages de la boîte** : serveur, port, sécurité SSL/TLS, identifiant, mot de passe, surveillance activable/désactivable, bouton **« Tester la connexion »** (renvoie le nombre de messages sur le serveur). Le mot de passe est stocké uniquement dans la base du CRM et **n'est jamais renvoyé** à l'interface ni dans l'export.
- **Aide** : les explications (mot de passe d'application Gmail, fournisseurs compatibles) sont repliées dans « ▸ Détails » — la fenêtre de réglages et la carte « 6 · Boîte email » de Paramètres suivent le principe « interface épurée » de la v4.6.

## Aucune migration, aucune nouvelle dépendance

- Table `emails` créée automatiquement au démarrage (`CREATE TABLE IF NOT EXISTS`, index unique sur l'UID POP3) — SQLite comme PostgreSQL. Vos contacts, dossiers, colonnes, tâches, contrats et paiements existants sont conservés.
- Le dossier `emails` est reparti à zéro si vous changez de compte (serveur ou identifiant) pour ne jamais mélanger deux boîtes.
- Rétention automatique : les **400 derniers emails** sont conservés dans la boîte du CRM.
- Variable optionnelle : `MAIL_POLL` (secondes, défaut 60).

## Côté API & agents (inclus)

- `GET /api/emails` (liste + recherche `?q=`), `GET /api/emails/{id}` (lecture complète, marque comme lu), `POST /api/emails/check`, `POST /api/emails/test`, `POST /api/emails/settings`, `POST /api/emails/read-all`, `PUT /api/emails/{id}`, `DELETE /api/emails/{id}`, `GET /api/emails/status`.
- `GET /api/notifications` renvoie aussi `mail` (non-lus) pour le badge.
- **MCP CRM : 19 outils** — ajout de `list_emails` (avec filtre non-lus) et `get_email` : vos agents IA peuvent lire les emails reçus.
- `/openapi.json` documente les nouveaux endpoints pour LibreChat.

## Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json` par ceux de ce dossier (`package-lock.json`, `Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable obligatoire (`MAIL_POLL` est facultatif).
3. Redéployez, ouvrez l'onglet **Email → Réglages**, choisissez votre fournisseur, collez votre identifiant et mot de passe, **Enregistrer** — la première vérification remplit la boîte et les alertes commencent.

## Fichiers

| Fichier | Changements v4.8 |
|---|---|
| `index.html` | Entrée « Email » dans la barre latérale (entre Dashboard n8n et Consignes du chatbot) avec badge indigo non-lus ; vue Email complète (KPIs, recherche, liste façon messagerie, lecture en fenêtre, réglages avec presets fournisseurs et test de connexion) ; badge email dans le polling ; alertes de type « Email reçu » (icône + libellé) ; carte « 6 · Boîte email » dans Paramètres ; styles v4.8 (liste `.mrow`, badge `.mbadge`) |
| `server.mjs` | Table `emails` + index unique ; client POP3 natif (tls/net) avec parsing MIME (RFC 2047, quoted-printable, base64, multipart, HTML nettoyé) ; vérification automatique 60 s + `MAIL_POLL` ; routes `/api/emails` (liste, status, lecture, vu/non-vu, read-all, réglages, test, check) ; alertes à l'arrivée ; champ `mail` dans `/api/notifications` ; mot de passe masqué dans `/api/settings` et l'export ; MCP 19 outils ; OpenAPI emails |
| `package.json` | version 4.8.0 |
| `package-lock.json` | version 4.8.0 |
| `Dockerfile` / `.dockerignore` | inchangés |

## Conservé de la v4.7 (rappel)

- Design **« SaaS UI kit »** complet (tokens, boutons dégradés, focus rings, cartes/KPI, tableaux, modales, thème sombre recalibré).
- **Contacts façon Google Sheets** : dossiers d'abord, cases à cocher, Déplacer vers, Supprimer la sélection, Tout supprimer, Export CSV, « + Colonne » avec renommage/suppression, saisie en ligne.
- **Import** : fichier CSV/TSV, copier-coller, feuille Google Sheets partagée avec mapping automatique.
- Interface épurée : documentation technique repliée dans Paramètres « ▸ Détails ».
- Barre latérale réductible, menu mobile, Assistant IA (conversations, agents), sortie des workflows n8n, journal des envois, connexion identifiant/mot de passe, MCP CRM, API CRM (Bearer API_KEY).
