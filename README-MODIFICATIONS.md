# CRM v5.1 — Modifications apportées

Version 5.1.0, construite sur la v5.0 (envoi d'emails avec signature + onglet « Envoyés »). **Toutes les fonctions existantes sont conservées** — cette version allège **l'intérieur des pages** : un seul bouton déroulant par barre d'actions, moins d'explications affichées, et les **colonnes des contacts créables/supprimables comme sur Google Sheets** depuis toutes les vues.

## 1. Un seul bouton « Menu » déroulant dans chaque page

- **Email** : les boutons « Nouvel email / Vérifier maintenant / Tout marquer comme lu / Réglages » sont regroupés dans **un seul bouton « Menu ▾ »** — un clic, une liste déroulante.
- **Accueil** : les 4 boutons « Contact / Tâche / Contrat / Paiement » deviennent **un seul bouton « Nouveau ▾ »**.
- **Alertes** : « Actualiser » et « Tout marquer comme lu » dans **un seul « Menu ▾ »**.
- **Fiche contact** : les 5 actions (Modifier, Tâche, Note, Contrat, Paiement) dans **un seul « Actions ▾ »**.
- **Contacts (vue dossiers)** : « Nouveau dossier » et « Importer » dans **un seul « Menu ▾ »**.
- **Contacts (vue tableau)** : « Nouveau contact / Importer / Exporter CSV » dans **un seul « Menu ▾ »**.
- **Automatisations n8n** et **détail d'un workflow** : « Actualiser / Créer un suivi » dans **un seul « Menu ▾ »**.
- Le menu déroulant se referme automatiquement quand on clique ailleurs ; un seul menu ouvert à la fois.

## 2. Fin des explications affichées en permanence

- Suppression du texte « Seuls les nouveaux emails s'affichent — les anciens messages de votre boîte sont ignorés » et de tous les sous-titres explicatifs des pages (Email, Alertes, Tâches, n8n).
- La rubrique Email affiche à la place **une seule ligne compacte** : « 2 non lus · 5 nouveaux emails · 12 envoyés · vérifié il y a 30 s » (remplace les 4 grandes cartes).
- La fenêtre de filtre garde un filtre lu/non lu **en liste déroulante** (« Tous (5) / Non lus (2) »).
- Les explications détaillées restent disponibles uniquement dans **Paramètres** et dans les « Réglages » de la boîte.

## 3. Contacts — créer et supprimer des colonnes comme sur Google Sheets

- **Menu « Colonnes ▾ »** dans la vue tableau : **« Nouvelle colonne »**, cases à cocher des colonnes standard, et liste des colonnes personnalisées avec **renommer / supprimer** directement dans le menu.
- **La création marche maintenant partout** : dans « Tous les contacts » et « Sans dossier », la colonne créée est **GLOBALE** (visible dans tous les dossiers) ; dans un dossier, elle reste propre à ce dossier (v5.0 l'interdisait hors dossier).
- Toujours façon Google Sheets : **survolez un titre de colonne** dans le tableau pour le renommer ou le supprimer ; clic sur une cellule pour la modifier.
- API : `POST /api/contacts/columns` accepte désormais `{name}` sans `folder_id` (colonne globale) ; `GET /api/contacts/columns?folder_id=n` renvoie les colonnes du dossier **+ les globales**.

## Conservé de la v5.0 (rappel)

- Envoi d'emails depuis le CRM (« Nouvel email », « Répondre ») avec la **signature Libre École** jointe automatiquement, nom d'expéditeur réglable, onglet **« Envoyés »** archivé, réglages SMTP + éditeur de signature, test d'envoi.
- MCP CRM 22 outils (`send_email`, `list_sent_emails`), OpenAPI 5.1.0.

## Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile`, `.dockerignore` inchangés).
2. Variables : aucune nouvelle variable obligatoire. Redéployez — rien à faire en base : les colonnes globales utilisent la table `contact_columns` existante (`folder_id` à NULL).

## Fichiers

| Fichier | Changements v5.1 |
|---|---|
| `index.html` | Menus déroulants uniques (Email, Accueil, Alertes, Fiche contact, Contacts dossiers/tableau, n8n, workflow) via helper `V.dd()`/`V.menuPop()` + fermeture automatique ; suppression des sous-titres explicatifs ; Email : ligne de stats compacte `.mstat` + filtre lu/non lu en `<select>` ; Contacts : menu « Colonnes » complet (+ Nouvelle colonne, cases standard, colonnes personnalisées renommer/supprimer) et menu « Menu » (Nouveau/Importer/CSV) |
| `server.mjs` | Colonnes personnalisées GLOBALES (`folder_id` NULL) : POST sans dossier + anti-doublon global, GET dossier renvoie globales + dossier ; version API 5.1.0 |
| `package.json` / `package-lock.json` | version 5.1.0 |
| `Dockerfile` / `.dockerignore` | inchangés |

---

# CRM v5.0 — Modifications apportées

Version 5.0.0, construite sur la v4.9 (boîte Email « nouveaux emails seulement »). **Toutes les fonctions existantes sont conservées** — cette version ajoute **l'envoi d'emails depuis le CRM avec votre signature** et **l'onglet « Envoyés »**.

## 1. Onglet « Envoyés » — tous les emails que vous avez envoyés

- Nouveaux **onglets en haut de la rubrique Email** : **« Reçus (n) »** / **« Envoyés (n) »** avec compteurs en direct (4ᵉ KPI « Emails envoyés »).
- Chaque email envoyé depuis le CRM est **archivé automatiquement** : destinataire, sujet, aperçu, date.
- Lecture complète, recherche instantanée (destinataire, sujet, contenu), case à cocher + **suppression en lot**, suppression à l'unité — les envois restent dans votre vraie boîte d'origine (la liste du CRM ne fait que s'alléger).
- Conservé pour les Reçus : puces « Tous / Non lus », Tout sélectionner, « Marquer comme lus », suppression définitive avec liste d'oubli (v4.9).

## 2. Envoyer des emails avec VOTRE signature

- Bouton **« Nouvel email »** (bouton principal de la rubrique Email) : destinataires (plusieurs adresses séparées par des virgules), sujet, message — et une case **« Ajouter ma signature en fin de message »** cochée par défaut.
- **Votre signature HTML Libre École est jointe automatiquement** : « Cordialement » + logo, **Yacine Seniani**, Manager de Libre École, 0775 16 78 56, Rue Ahmed Faouci, Villa N°107, Reghaia, ALGER.
- L'email est construit en **multipart/alternative** (texte brut + HTML avec signature) : il s'affiche parfaitement sur mobile comme sur ordinateur, accents compris (UTF-8 quoted-printable).
- **Nom d'expéditeur** réglable (« Yacine Seniani — Libre École »), affiché chez le destinataire.
- **Bouton « Répondre »** dans chaque email reçu : la fenêtre d'envoi s'ouvre préremplie (Re: + citation du message d'origine) — signature ajoutée pareillement.

## 3. Signature modifiable dans Réglages

- Réglages → Email : **éditeur de signature** (HTML libre) + bouton **« Remettre ma signature d'origine »** ; aperçu de la signature affiché dans la fenêtre d'envoi.
- Case à décocher dans la fenêtre d'envoi pour partir **sans** signature quand vous le voulez.

## 4. Serveur d'envoi (SMTP) — sans nouvelle dépendance

- Réglages → Email : **« Envoi d'emails (SMTP) »** — serveur, port (465 SSL / 587 STARTTLS / sans chiffrement), test dédié **« Tester l'envoi »**.
- Les presets fournisseurs préremplissent **les deux** serveurs : réception POP3 **et** envoi SMTP (Gmail, Outlook/Office 365, OVH, Orange, Free, La Poste, Yahoo, iCloud).
- Identifiant et mot de passe d'envoi = ceux de votre boîte (aucun champ de plus à retenir).
- **Client SMTP natif** (tls/net, aucune nouvelle dépendance npm) : EHLO, STARTTLS, AUTH LOGIN, MAIL/RCPT/DATA avec point-doublé — comme le client POP3 de la v4.8.

## Côté API & agents (inclus)

- `POST /api/emails/send {to, subject, body, sig}` — envoie l'email (signature par défaut), le garde dans « Envoyés » ; renvoie une erreur claire si le SMTP n'est pas configuré ou refusé (ex. mot de passe d'application manquant).
- `GET /api/emails/sent` (filtre `?q=`), `GET /api/emails/sent/{id}`, `DELETE /api/emails/sent/{id}`, `POST /api/emails/sent/bulk-delete {ids}`.
- `POST /api/emails/smtp-test` — authentification SMTP sans envoi ; `GET /api/emails/status` renvoie `sent`, `smtpConfigured`, `smtpHost/Port/Sec`, `fromName`, `sig`, `sigPreview`.
- `POST /api/emails/settings` accepte `smtp_host`, `smtp_port`, `smtp_sec`, `smtp_user`, `smtp_pass`, `mail_from_name`, `mail_sig`.
- **MCP CRM : 22 outils** — ajout de `send_email` (vos agents IA peuvent écrire un email au client, signature incluse) et `list_sent_emails`.
- `/openapi.json` documente `sendEmail` et `listSentEmails`.

## Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable obligatoire (`MAIL_POLL` reste facultatif, défaut 60 s).
3. Redéployez — la table `mail_sent` est créée automatiquement au démarrage (`CREATE TABLE IF NOT EXISTS`, SQLite comme PostgreSQL). Ensuite : Réglages → Email → choisissez votre fournisseur (les deux serveurs se préremplissent), identifiant + mot de passe d'application, « Tester l'envoi », Enregistrer.

## Fichiers

| Fichier | Changements v5.0 |
|---|---|
| `index.html` | Onglets « Reçus / Envoyés » avec compteurs + 4ᵉ KPI « Emails envoyés » ; bouton principal « Nouvel email » ; fenêtre d'envoi (destinataires multiples, sujet, message, case signature + aperçu) ; bouton « Répondre » avec citation dans la lecture des Reçus ; lignes « Envoyés » (À + destinataire, suppression, suppression en lot) ; Réglages enrichis (section Envoi SMTP, nom d'expéditeur, éditeur de signature + remise à l'origine, « Tester l'envoi ») ; presets POP3+SMTP par fournisseur |
| `server.mjs` | Table `mail_sent` (archivage des envois, rétention 1000) ; signature par défaut Libre École + réglages `mail_sig` / `mail_from_name` / `smtp_*` ; client SMTP natif (EHLO/STARTTLS/AUTH LOGIN/DATA) ; constructeur MIME multipart/alternative (UTF-8 quoted-printable, sujet RFC 2047) ; `mailSend` partagé (validation destinataires, envoi, archivage) ; endpoints `send`, `smtp-test`, `sent` (liste/lecture/suppression/bulk-delete), `status` enrichi ; MCP 22 outils ; OpenAPI 5.0.0 |
| `package.json` / `package-lock.json` | version 5.0.0 |
| `Dockerfile` / `.dockerignore` | inchangés |

## Conservé de la v4.9 (rappel)

- **Seuls les NOUVEAUX emails** : à la première vérification d'une boîte (et après chaque changement de compte), tous les messages déjà présents sur le serveur sont ignorés (ni téléchargés, ni affichés, ni alertés) — KPI « Nouveaux emails reçus », bouton « Effacer et repartir de zéro » dans Réglages.
- **Filtres** : recherche instantanée insensible à la casse + puces « Tous (n) / Non lus (n) » avec compteurs.
- **Suppression définitive** : case à cocher + barre d'actions en lot, « Supprimer » à l'unité, liste d'oubli `mail_deleted` (un email supprimé n'est plus jamais réimporté ni réalerté, alertes fantômes résolues automatiquement).
- **Interface fluide** : ouverture, lu/non lu et suppression sans rechargement de page (fin du « il charge à chaque fois »).

## Conservé de la v4.8 (rappel)

- Rubrique **Email** entre « Dashboard n8n » et « Consignes du chatbot », badge indigo non-lus, lecture POP3 native (Gmail, Outlook, OVH, Orange, Free, La Poste, Yahoo, iCloud), vérification 60 s, alertes toast 🔔 / cloche / onglet Alertes.
- Design **« SaaS UI kit »**, contacts façon Google Sheets (dossiers, cases à cocher, colonnes, import CSV/Google Sheets), interface épurée (aide repliée), barre latérale réductible, Assistant IA, MCP CRM, API CRM (Bearer API_KEY), connexion identifiant/mot de passe.
