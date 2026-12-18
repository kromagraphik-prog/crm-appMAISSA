# RAPPORT v5.24 — Sécurité, qualité, fonctions pour vendre

**Date : 16 décembre 2026 · Version : 5.24.0 (construite sur 5.23.0) · Toutes les fonctions existantes sont conservées**

Vérifications d'ensemble : `node --check server.mjs` et sur tous les modules `src/` ✔ · `npm test` : **29/29 tests passent** ✔ · démarrage réel testé (SQLite et logique PostgreSQL inchangée) ✔ · interface re-vérifiée après chaque modification (5 blocs `<script>` syntaxiquement valides) ✔.

---

## VERSION v5.31.2 (18 décembre 2026) — Audit visuel complet, zéro défaut

- Audit automatisé : 30 routes × 4 viewports (1280 / 834 / 390 / 360) × états superposés (menus, cloche, modales, onglets fiches) = 220 contrôles ; détecteur de débordements, textes coupés, chevauchements (comparés par fragments réels), polices < 9,5 px, cartes sans espacement.
- Causes racines corrigées sans masquage : grilles `1fr` → `minmax(0,1fr)` (dont la grille `body` qui poussait tout le contenu hors écran), `.fa` avec retour à la ligne (les boutons débordaient à gauche), `details.doc` dé-maské (`overflow-x:auto` + `overflow-wrap:anywhere` — la documentation API était coupée de 320 px), coupure des tokens longs dans les tableaux, listes du composeur WhatsApp contraintes, libellés du calendrier à 10,5 px, `flex-wrap` préventif sur `.hd`/`.chips`.
- Vérifié : calendrier 7 colonnes tient dans 360 px, réglages avec URL longues repliées proprement, modales plein écran propres, aucun scroll horizontal de page sur les 4 tailles.
- Tests : 46/46 réussis. Note : ne pas laisser un serveur de démonstration sur le port 3997 pendant `npm test` (le test « disjoncteur » démarre son serveur enfant sur ce port).

---

## VERSION v5.31.1 (18 décembre 2026) — Retour sur l'ancien design

- Restauration intégrale du design v5.30.2 depuis l'historique git (couche CSS v5.31, tableau de bord, fiche contact, chronologie, documents, modèles, composeur WhatsApp : aspect d'origine).
- Correctifs fonctionnels conservés : menus positionnés/bornés au viewport (cause réelle : `backdrop-filter` de l'en-tête comme containing block des `position:fixed`), cloche de notifications avec données fraîches + « marquer lu » par item, doublon de sous-titre supprimé, aperçu des documents (bouton + serveur `inline`), composeur WhatsApp envoi seul avec modèles et pièces jointes, indicateurs du tableau de bord réordonnables et persistés, ergonomie mobile minimale (16 px, modales plein écran, tableaux défilables), test agenda sur jour de semaine.
- Vérifié au navigateur : ancien dashboard restauré, menu entièrement visible (desktop et 375 px), popup notifications synchrones avec le badge, aperçu image et PDF fonctionnels, composeur WhatsApp avec modèles/pièces jointes, réordonnancement persisté (`prefs/dash`), aucun débordement mobile.
- La refonte v5.31.0 écartée est archivée dans `crm-v5.31.0-refonte-attio/`.
- **Tests : 48, 46 réussis, 0 échec.**

---

## VERSION v5.31.0 (18 décembre 2026) — Refonte UX/UI complète (style Attio / Twenty)

- **Menus déroulants (cause réelle)** : l'en-tête de page porte un `backdrop-filter` qui devient le containing block des éléments `position:fixed`, et l'ancrage CSS `right:0` faisait s'ouvrir les menus hors écran (texte invisible). Correctif : le menu est détaché vers `<body>` pendant l'ouverture, positionné sous son bouton puis borné au viewport (droite/gauche/haut, avec seconde passe en `requestAnimationFrame` contre les géométries périmées). Vérifié au navigateur : 8 ouvertures consécutives, menu entièrement visible sur desktop comme à 375 px.
- **Notifications** : données rechargeées à chaque ouverture (fini le `_NITEMS` périmé), badge et liste synchrones, action « marquer lu » par item, rendu défensif par ligne ; testé en direct (badge 3 ↔ 3 lignes, action → badge 2).
- **Tableau de bord** : nouvelle disposition (indicateurs personnalisables réordonnables et persistés `prefs/dash` — vérifié `["taches","contacts","alertes","retards","primes"]`), alertes/tâches à gauche, chiffres clés + activité + n8n à droite, cartes compactes.
- **Fiche contact** : identité + actions + 4 KPI cliquables (ouvrent les onglets), champs compacts, Rendez-vous toujours visible, notes vocales/fichiers en lignes compactes, chronologie groupée par jour.
- **Documents** : liste compacte avec aperçu/téléchargement/déplacement/renommage/suppression directs ; prévisualisation native (PDF/image/vidéo/audio) grâce au passage en `content-disposition: inline` côté serveur ; « modèles de documents » et documents de fiche partagent le même style de lignes.
- **Modèles de messages** : recherche (nom + contenu), lignes compactes (canal, aperçu, actions), rappels repliés.
- **WhatsApp** : onglet = interface d'envoi seule (destinataires, insertion de modèle, IA, pièce jointe, document du CRM, envoi) + derniers messages reçus + journal + règles programmées compactes ; plus aucune conversation.
- **Mobile ≤ 640 px** : modales plein écran (en-tête/pied ancrés), saisies 16 px anti-zoom iOS, tableaux défilants, KPI 2 colonnes, onglets défilants, actions en grille, popup notifications en feuille ; aucun débordement horizontal mesuré (Accueil, Contacts, fiche, Documents, Modèles, WhatsApp).
- **Agenda (tests)** : la réservation vise le prochain jour de semaine — l'agenda étant fermé le week-end par défaut, l'ancien test échouait tous les vendredis.
- **Tests** : 48, 46 réussis, 0 échec, 3 exécutions consécutives stables.

---

## VERSION v5.30.2 (17 décembre 2026) — Clés VAPID d'environnement réellement utilisées

- **Symptôme** : « Clés VAPID invalides » au test alors que `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` formaient une paire valide dans le conteneur ; et côté navigateur « Provided applicationServerKey does not match the key in the existing subscription ».
- **Cause** : la clé privée d'environnement est un **scalaire base64url brut de 32 octets**, mais `sendPush` faisait `JSON.parse(priv)` (format JSON JWK de l'ancien déploiement) → échec systématique, message générique. Le navigateur, lui, gardait l'abonnement créé avec l'ancienne clé publique (de la base) et refusait de ré-abonner avec la nouvelle.
- **`vapidOf` (server.mjs)** : priorité absolue aux variables d'environnement (`push_pub`/`push_priv` ignorés dès qu'une privée d'env existe) ; conversion du scalaire en JWK `{kty:'EC', crv:'P-256', d, x, y}` (x = octets 1-32, y = 33-64 de la publique après 0x04) ; publique dérivée de `d` si la publique d'env est absente ; JSON JWK accepté pour compatibilité ; cohérence privée/publique contrôlée et journalisée (non bloquante).
- **`sendPush`** : consomme le JWK objet normalisé, plus de `JSON.parse` ; en cas d'échec, la **raison exacte** (quelle clé, pourquoi, octets reçus) va dans les `errors` du test et dans `sys_log` (source `push`). `/api/push/key` répond 500 avec la même raison si les variables sont mal formées.
- **`index.html pushOn`** : avant `subscribe()`, suppression de l'ancien abonnement côté serveur (`push/unsubscribe`) puis du navigateur (`old.unsubscribe()`) — plus d'erreur « applicationServerKey does not match » après rotation des clés.
- **Tests** : 48 au total, 46 réussis, 0 échec. Deux serveurs enfants lancés avec les variables d'environnement (ports 3993/3994) : clé publiée = exactement `VAPID_PUBLIC_KEY` (base ignorée), envoi signé accepté par le mock (201, aucune erreur VAPID) ; clé privée mal formée → raison précise exposée (« VAPID_PRIVATE_KEY (environnement) invalide : attendu un scalaire base64url de 32 octets, reçu N octet(s) »).

---

## VERSION v5.30.1 (17 décembre 2026) — Notifications push : envoi corrigé, diagnostics clairs

- **Cause du bug** : envoi d'un POST sans payload au service push — Apple (web.push.apple.com) refuse toute requête sans corps chiffré (Google/FCM aussi), donc 0 envoi réussi ; et l'interface du bouton « Tester » confondait « 0 envoyé » avec « aucun appareil abonné ».
- **Correction serveur (`server.mjs`)** : `sendPush` chiffre désormais le payload JSON `{title, body, url}` selon **RFC 8291 + RFC 8188 (aes128gcm)** sans nouvelle dépendance — ECDH P-256 éphémère, HKDF-SHA256 (`WebPush: info` \0 || clé client || clé éphémère ; cek = `Content-Encoding: aes128gcm\0`, nonce = `Content-Encoding: nonce\0`), AES-128-GCM sans AAD, en-tête `salt(16) || rs(4096) || idlen(65) || clé publique éphémère`. **Constantes validées dans les deux sens contre deux références** (web-push node 4.0, http_ece python) : banc de vérification bidirectionnel exécuté avant mise en production du correctif.
- **Service worker (`sw.js`)** : affiche `event.data.json()` directement (le navigateur déchiffre) ; fallback `/api/push/latest` conservé ; cache renommé `crm-v5.30.1` pour forcer la mise à jour des clients.
- **Diagnostics honnêtes** : `sendPush` retourne `{ sent, total, errors }` ; `POST /api/push/test` expose les trois (l'interface n'affiche « Aucun appareil abonné » que si `total = 0`, sinon « Envoyée à N sur M » avec la raison du refus — ex. « HTTP 403 — UnauthorizedRegistration »). Les refus sont journalisés dans `sys_log` (source `push`). Le test ignore les préférences (kind `test`) ; les abonnements 404/410 restent purgés automatiquement.
- **Tests** : 47 au total, 45 réussis, 0 échec (2 ignorés = PostgreSQL réel indisponible dans l'environnement, comme avant). Nouveau test de bout en bout : un service push factice déchiffre le payload reçu **exactement comme un navigateur** (title « Notification de test », url `/#alerts`), vérifie `Content-Encoding: aes128gcm` + `Authorization: vapid t=…` sur chaque envoi, la comptabilité `total=3, sent=1`, le signalement du 403 et la purge du 410. Le test push v5.28 utilise désormais de vraies clés ECDH (le chiffrement exige des clés valides).

---

## VERSION v5.30.0 (17 décembre 2026) — Assistant IA : contrôle total du CRM via MCP

- Le serveur MCP couvre désormais **toutes** les opérations du CRM : **72 outils** (53 précédents inchangés + **29 nouveaux**).
- **Suppressions (10 outils, tous avec `confirm: true` obligatoire et audit « via MCP »)** : contacts, tâches, contrats, paiements, devis/factures, dossiers de classement (les contacts repassent « sans dossier »), modèles, segments, rendez-vous, documents (fichier disque supprimé comme la route HTTP).
- **Agenda** : `list_appointments` (filtre from/to), `update_appointment` (statut prévu|fait|annulé|absent, replanification, durée) — même validation `AAAA-MM-JJ HH:MM` que la route HTTP.
- **Alertes** : `update_alert` (read/resolved). **Documents** : `list_docs` (par contact ou global).
- **WhatsApp automatique** : `list_wa_rules`, `create_wa_rule` (kind contract|payment|contact_new, days, hour, wdays, template avec variables), `update_wa_rule` (dont activation/suspension), `delete_wa_rule` (confirm, nettoie la file en attente), `list_wa_queue` (plafond du jour, pause), `run_wa_queue` (planification + envoi dans la limite du plafond), `set_wa_paused` (pause/reprise des envois auto).
- **Utilisateurs (admin)** : `list_users`, `create_user`, `update_user`, `delete_user` — confirm: true exigé, protection du **dernier administrateur actif**, perms normalisées via `normPerms`.
- **Réglages** : `get_settings` (mots de passe, clé OpenRouter, tokens et secrets jamais renvoyés ; état WhatsApp/SMTP), `update_settings` (liste blanche identique à la route HTTP : consignes chatbot, coordonnées entreprise, conditions de facture, assistant IA… — confirm: true).
- **Lecture** : `get_contact_history` (activités, tâches, contrats, paiements, alertes), `search_all` (recherche mot-clé sur contacts, contrats, devis/factures, paiements).
- **Tests** : 46 tests, 44 réussis, 0 échec (2 ignorés = PostgreSQL réel indisponible dans l'environnement, comme avant). Nouveau test de bout en bout : confirm obligatoire sur chaque suppression, cycle utilisateur créer→désactiver, réglages sans secrets puis modifiés avec confirm, cycle règle WhatsApp créer→suspendre→supprimer, pause + exécution de la file, alerte résolue, historique, recherche globale, suppression de contact vérifiée.

---

## VERSION v5.29.0 (17 décembre 2026) — Fiche contact allégée + serveur MCP étendu

- **Fiche contact** : le mini-dashboard « En bref » (tâches, alertes, contrats, paiements) passe **avant** la carte d'identité — il était décalé en bas de page par la grande carte d'identité (constat mesuré : 849 px → 191 px). Suppression/réduction des textes d'explication : sous-titres des cartes Rendez-vous, Devis & Factures et Chronologie supprimés ; documents (« Notes vocales et fichiers de ce client. »), désinscription WhatsApp et vide vocal raccourcis.
- **Serveur MCP (`MCP_TOOLS` + `mcpCall`)** — les 24 outils existants sont inchangés, **19 nouveaux** (43 au total) :
  - **Devis & factures** : `list_invoices`, `get_invoice`, `create_invoice` (items `desc/qty/price`, TVA en %, numéro `DEV-/FAC-AAAA-NNNN` et total calculés comme la route HTTP), `update_invoice` (recalcul total), `send_invoice_email` (PDF via `rawAtts`, statut brouillon → envoyé), `get_invoice_pdf_url` ;
  - **Contrats & paiements** : `create_contract`, `update_contract`, `create_payment`, `update_payment` (statut « payé » → `paid_at` = jour) ;
  - **WhatsApp** : `send_whatsapp` (un contact), `send_whatsapp_bulk` (folder_id ou ids ≤ 500, personnalisation `{prenom}` via `persTxt`, pause `WA_BULK_MS`, **plafond quotidien `WA_DAILY_MAX`** vérifié avant chaque envoi, **confirm: true exigé**) ;
  - **Modèles & segments** : `list_templates`, `create_template`, `send_template` (variables remplacées, envoi email et/ou WhatsApp selon le canal) ; `list_segments` ;
  - **Rappels & tableau de bord** : `list_reminders`, `create_reminder_rule` (configuration des rappels d'échéances, **confirm: true exigé** — réservé admin côté HTTP), `get_dashboard` (CA du mois, primes à encaisser, contrats ≤ 30 j, retards, taux de renouvellement).
  - **Règles appliquées** : permissions alignées sur les routes HTTP équivalentes ; erreurs claires en français ; chaque écriture est tracée dans `audit_log` avec la mention **« via MCP »** ; `capabilities.tools.listChanged: true` ; `serverInfo.version` incrémentée (5.29.0).
  - Refactor : `invoiceNum`/`invoicePdf` hissés au niveau module (partagés par les routes HTTP et le MCP, comportement inchangé).
- **Tests** : 45/45 (`npm test`). Nouveau test MCP de bout en bout : `initialize` (listChanged + version), `tools/list` (43 outils, anciens conservés), `tools/call` sur toute la chaîne factures/contrats/paiements, confirm obligatoire, erreurs en français, préférences rappels, dashboard, audit « via MCP » vérifié via l'historique du contact.

---

## VERSION v5.28.0 (17 décembre 2026) — WhatsApp sans chat, dashboard personnalisable, notes vocales, modèles simplifiés, Web Push

- **WhatsApp sans discussion** (demande explicite : « pas de chat, seulement envoi de messages ou réception du dernier message ») : l'onglet affiche l'écran d'envois (destinataire unique, dossier ou tous les contacts + assistant IA) et une carte « **Derniers messages reçus** » — le dernier message reçu par contact (`wa_msgs dir='in'`, rapprochement automatique avec la fiche client via normalisation du numéro, endpoint `GET /api/waha/lastin`). Le bouton « WhatsApp » d'une fiche pré-remplit le destinataire au lieu d'ouvrir une conversation ; l'ancien écran de chat n'est plus atteignable.
- **Tableau de bord personnalisable** : « Personnaliser les indicateurs » ouvre une liste de **10 KPI** cochables, enregistrée **par utilisateur** (`dash_kpis_<user>`) ; validation stricte des ids côté serveur (`[a-z0-9_]{1,20}`, max 20). Les 4 indicateurs par défaut restent l'affichage initial.
- **Notes vocales utilisables** : cause du bug — fichier servi en `attachment` sans support des plages **Range** (Safari/iOS ne peuvent pas lire) et aucun bouton de téléchargement. Corrections : `inline` + `Accept-Ranges` + réponses **206/Content-Range** pour l'audio, `?dl=1` force le téléchargement, enregistrement **audio/mp4 d'abord** (compatible iPhone) puis webm/opus.
- **Modèles simplifiés** : rappels automatiques repliés dans « réglages avancés » ; cartes réduites (nom + canal + aperçu) ; formulaire épuré avec **variables cliquables** insérées au curseur ; l'API `templates` (POST/PUT) est inchangée.
- **Web Push (sans casser le reste)** :
  - **Correction d'un bug latent v5.25** : `crypto.createPrivateKey` recevait la clé JWK en *chaîne* → exception silencieuse → **aucun push jamais envoyé**. Corrigé (`JSON.parse`).
  - Clés VAPID depuis les variables Coolify **`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`** (prioritaires sur les clés générées stockées ; rien ne plante si absentes). Lib npm `web-push` inutile : signature ES256 VAPID déjà implémentée sans dépendance → package-lock inchangé.
  - Endpoints : `GET /api/push/key`, `POST /api/push/subscribe`, **`POST /api/push/unsubscribe` (nouveau)**, `POST /api/push/test`, `GET /api/push/latest` (session requise) — tables `push_subs` / `push_queue` avec colonne **`uname`** (jamais `user`) ; nouvelle colonne `url` migrée par `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` (PG) / try-catch (SQLite).
  - **Déclencheurs, chacun choisit** (préférences `GET/POST /api/push/prefs`, défaut tout activé) : **échéances contrats & paiements à J-7 / J-3 / J** (canal « push » dans la table `reminders`, anti-doublon), **nouvelle tâche créée**, **nouvelle alerte** (existant, désormais filtré par préférences), **fin d'un envoi groupé WhatsApp** (synthèse envoyés/échecs/ignorés). Contenu minimal, sans donnée sensible.
  - **sw.js v5.28** : plus **aucune** réponse `/api/*` en cache (réseau seul, message hors-ligne à l'app) ; **purge de tous les caches à la déconnexion** (et à l'expiration de session) via `postMessage({type:'purge'})` ; le clic sur une notification **ouvre la bonne page** (donnée `url` reçue du push) ; nom de cache incrémenté → les anciens caches disparaissent à l'activation.
  - **Paramètres → Notifications push** : « Activer les notifications sur cet appareil », état (activées / refusées / non supportées / HTTPS requis), « Tester », 4 cases de préférences, explication **iPhone (iOS 16.4+ : Ajouter à l'écran d'accueil puis autoriser)**.
  - **Nettoyage automatique** des abonnements 404/410 : existant, désormais **vérifié par test** (faux service de push réglable 201/410).
- **Tests** : 44/44 (`npm test`). Ajout : clés VAPID P-256 réelles dans l'environnement de test, push de bout en bout (abonnement → test → 1 appareil notifié), `latest` avec url, 410 nettoyé, désabonnement, préférences, prefs dashboard filtrées, `waha/lastin`.

---

## FONCTION NOUVELLE v5.27.0 (17 décembre 2026) — Assistant IA (OpenRouter) pour emails et WhatsApp

- **Ce que ça fait** : dans la messagerie, un bouton « ✨ Générer avec l'IA » rédige le contenu. **Email** : champ de consigne optionnel + bouton au-dessus de l'objet → l'objet ET le corps sont remplis, personnalisés avec le nom, le prénom et toutes les infos du contact (société, formation, statut, commentaires, notes…). **WhatsApp** : bouton ✨ dans la barre de conversation et dans le mode envoi-seul (« Envoyer maintenant ») — une petite fenêtre recueille la consigne, le texte généré atterrit dans la zone de message pour relecture avant envoi.
- **Moteur** : OpenRouter (compatible centaines de modèles). Clé API réglée dans **Paramètres → Assistant IA (OpenRouter)** ou variable Coolify `OPENROUTER_KEY` / `OPENROUTER_MODEL` (défaut `openai/gpt-4o-mini`). La clé n'est jamais réaffichée ni renvoyée par l'API (`ai_or_key_set` booléen uniquement).
- **Serveur** : `POST /api/ai/generate` (authentifié) construit le prompt à partir de la fiche contact (`SELECT * FROM contacts` via `one(... varargs)`) + de la consigne utilisateur, appelle `{url}/chat/completions` (timeout 45 s, AbortController), attend un JSON `{"subject","body"}` pour l'email (parse tolérant, repli « 1ʳᵉ ligne = objet ») et un texte brut pour WhatsApp ; erreurs OpenRouter → 502 avec message lisible + trace dans `sys_log`. Sans clé → 400 avec mode d'emploi.
- **Vie privée & sécurité** : seules les infos de la fiche utile partent vers le modèle choisi par l'utilisateur ; l'appel est authentifié comme le reste de l'API ; le bouton reste visible sans clé mais renvoie le message d'aide (400).
- **Tests** : `npm test` — 43 tests. Le nouveau test d'intégration branche un **mock OpenRouter** et prouve que le **prénom du contact est bien transmis au modèle** (objet « Objet IA OK » + corps « Bonjour Ali… »), que WhatsApp renvoie un texte sans objet, et les cas 401 / 400 / clé jamais renvoyée.

---

## CORRECTIF v5.26.1 (17 décembre 2026) — PostgreSQL « syntax error at or near "user" »

- **Cause** : `user` est un mot réservé PostgreSQL ; les tables `push_subs` et `push_queue` (notifications push, v5.24) avaient une colonne `user` — la création du schéma plantait sur PostgreSQL (SQLite, lui, accepte ce nom, d'où des tests verts jusqu'ici).
- **Correctif** : colonne renommée `uname` dans `src/db.mjs` (DDL) et dans les 4 requêtes de `server.mjs` (`INSERT INTO push_queue`, `INSERT INTO push_subs`, `SELECT … FROM push_queue WHERE uname=?` de `/api/push/latest`, filtre JS `s0.uname === toUser` de `sendPush`). Balayage automatique de tout le schéma (34 tables ; DDL, INSERT, SET, WHERE, ORDER BY) contre la liste des mots réservés PostgreSQL : aucun autre identifiant réservé.
- **Migration sûre** (les deux moteurs) : au démarrage, si `user` existe encore dans `push_subs`/`push_queue`, `ALTER TABLE … RENAME COLUMN "user" TO uname` (PG, détecté via `information_schema.columns`) ou `ALTER TABLE … RENAME COLUMN user TO uname` (SQLite, détecté via `PRAGMA table_info`) — aucune donnée perdue, idempotent.
- **Tests PostgreSQL réels** (`tests/pg.integration.test.mjs`, ajoutés à `npm test`, 42 au total) : serveur démarré contre un vrai PostgreSQL (moteurs : `POSTGRES_TEST_URL` > docker `postgres:16` > paquet `embedded-postgres`, binaires réels ; saut propre si aucun disponible). Base **vide** : 34 tables créées, zéro colonne `user`, création contact + RDV + abonnement push (stocké avec `uname`) + `push/latest` + règles WhatsApp. Base **v5.23 remplie** : schéma et données d'époque (colonne `user`, sans `optout_wa`/`custom_data`/`docs.contact_id`/`docs.folder_id`/`invoices.sign_*`/`alerts.dedupe`, sans les tables v5.24+) → migration vérifiée : renommage sans perte (uname = ancienne valeur), colonnes récentes ajoutées, tables récentes créées, anciens contacts/contrats lisibles via l'API, nouveaux écritures OK sur les tables migrées.

---

## FONCTIONS NOUVELLES v5.26.0 (17 décembre 2026)

1. **Dossiers de documents** — table `doc_folders` + `docs.folder_id` ; routes `/api/docs/folders` (créer/lister/supprimer — suppression sans toucher aux fichiers) ; interface : barre de dossiers au-dessus de la liste, téléversement rangé dans le dossier ouvert, bouton « déplacer » sur chaque document, recherche + filtre combinés.
2. **Correctif « T is not a function »** — dans `dash()` (`T = td.length`) et `tasks()` (`T = today()`), des variables locales nommées `T` masquaient la fonction de traduction globale utilisée juste après (`T("Menu")`, `T("Tâches")`…). Les deux locales sont renommées `TD` ; balayage complet du fichier pour vérifier qu'aucun autre conflit ne subsiste.
3. **Agenda de rendez-vous + chatbot** — table `appointments` (contact, titre, début `AAAA-MM-JJ HH:MM`, durée, note, statut prévu/fait/annulé, source manuel/chatbot) ; réglages `cal_hours` (JSON par jour 1-7), `cal_slot` (30 min), `cal_days` (horizon 60 j) ; `slotsFor()` calcule les créneaux libres (ouverture − RDV pris) ; routes `/api/appointments` (CRUD + statuts), `/api/cal/slots`, `/api/cal/config`. **Chatbot** : webhook public `/api/hooks/cal/<token>` (token propre, action `slots` / `book` — contact créé si inconnu, créneau occupé refusé avec liste d'alternatives, alerte + notification à chaque réservation) et outils MCP `cal_slots` / `cal_book` ; URL affichée dans l'Agenda, dans Consignes du chatbot et exposée par `/api/config` (`calHookUrl`). Interface : rubrique « Agenda » (perm. `cal`, icône horloge) avec vue mensuelle cliquable, créneaux cliquables pour programmer, prochains RDV, fiche client enrichie (carte RDV + bouton « Programmer un rendez-vous »).
4. **WhatsApp « envoi seul » (`WA_SEND_ONLY=1`)** — `waSyncAll` court-circuitée ; `/api/waha/chats` : ni synchronisation ni enrichissement WAHA (liste locale uniquement) ; `/api/waha/history` : aucun appel `waSyncChat` ; webhook WAHA : acquittement immédiat, aucun message ni notification ni activité stockés ; `waha/status` et `/api/config` exposent `send_only`. Interface : `V.wa()` bascule vers l'écran **« Envois WhatsApp »** — connexion (poll max 60 s), envoi à un contact / un dossier / tous (variables {prenom}/{nom} rendues, opt-out filtré serveur), journal (`/api/wa/log`, rapprochement contact par suffixe de numéro), règles + file + compteur du jour. Compatible waha ET cloud.
5. **Planificateur WhatsApp automatique** — tables `wa_rules` (nom, kind contract|payment|contact_new, days, hour, wdays, template, active) et `wa_queue` (rule_id, kind, ref_id, contact_id, chat, text, due, status en attente|envoyé|échec|ignoré, error, sent_at) ; `waScanRules()` (toutes les 20 min + au boot) crée les entrées dues avec déduplication stricte (règle + objet) ; `waWorker()` unique (verrou, toutes les 60 s) : traite les messages dus avec pause `WA_BULK_MS`, **plafond quotidien `WA_DAILY_MAX`** (défaut 50, les messages au-delà attendent le lendemain), ignore les désinscrits (« ignoré : désinscrit »), **disjoncteur** après 5 échecs consécutifs : mise en pause (`wa_paused`), alerte critique + Journal des erreurs, reprise par `/api/wa/resume` ou bouton ; variables de modèles {prenom} {nom} {echeance} {montant} {contrat} {entreprise}.
6. **Désinscription WhatsApp** — colonne `contacts.optout_wa` (case sur la fiche + menu d'actions, bandeau sur la fiche) ; envoi unitaire refusé, envoi groupé sauté (« ignoré : désinscrit »), messages automatiques classés « ignoré ».
7. **Divers** — journal des envois `/api/wa/log` (état envoyé/échec + raison), OpenAPI étendue, variables Coolify documentées dans Paramètres (`WA_SEND_ONLY`, `WA_DAILY_MAX`), README : moteur NOWEB recommandé, `WAHA_STORE_ENABLED` non nécessaire. Tests : 40 (3 nouveaux blocs — serveur enfant `WA_SEND_ONLY=1`/`WA_DAILY_MAX=2` pour zéro lecture WAHA + webhook ignoré + désinscription + dédup + plafond ; serveur enfant avec WAHA mort pour le disjoncteur + reprise ; agenda complet via hook + MCP).

---

## FONCTIONS NOUVELLES v5.25.0 (17 décembre 2026)

1. **Rappels automatiques 30/15/7 jours** — moteur `runReminders()` : à chaque échéance (contrat actif `expiry` ou paiement non réglé `due`) atteignant exactement J-30, J-15 ou J-7, envoi email (boîte connectée SMTP) et/ou WhatsApp (WAHA/Cloud) au client avec message paramétrable (variables {prenom} {echeance} {montant} {contrat} {entreprise}). Planifié : au démarrage (45 s), toutes les heures, et à chaque visite (throttlé 30 min). Anti-spam : table `reminders` avec unicité (objet, jour, canal) ; une seule alerte interne récapitulative par jour. Configuration dans la rubrique **Modèles** (activation, jours, canaux, textes) + historique des envois.
2. **Modèles de messages** — table `templates` + CRUD `/api/templates` ; 3 modèles créés au premier démarrage (Relance de paiement, Message de bienvenue, Rappel de renouvellement). Interface : nouvelle rubrique **Modèles** (nav) ; envoi réel via le bouton « Relancer » (contrats/paiements/fiche) : choix du modèle, du canal, aperçu rendu modifiable, envoi via `/api/emails/send` ou `/api/waha/send`, journalisé dans les activités du contact.
3. **Tableau de bord chiffré** — `/api/stats` étendu (champs conservés) : `ca_mois` (paiements payés ce mois), `a_encaisser` (primes non réglées), `contrats_expirant_30j` + liste, `taux_renouvellement` (contrats expirés ≤ 6 mois ayant un successeur même client), `par_commercial` (colonne `contacts.owner` = créateur, CA joint). Affiché dans une carte dédiée de l'accueil.
4. **Doublons** — import CSV : règle historique (email exact ou téléphone exact) + nouveau rapprochement par suffixe de 9 chiffres ; création/édition manuelle : `/api/contacts/dup` vérifie avant enregistrement, l'interface affiche la fiche en cause et demande confirmation (création possible en confirmant).
5. **Signature électronique des devis** — colonnes `invoices.sign_token/sign_status/sign_name/sign_at` ; bouton « Signature » sur chaque ligne → lien public `/sign/<token>` (page autonome sans connexion, résumé du devis, nom + Accepter/Refuser) ; POST public `/api/sign/<token>` → statut « accepté », alerte + push à l'équipe, audit ; lien copiable et envoi par email prérempli.
6. **Recherche globale** — `/api/search` (filtrée par les permissions de chaque rubrique) + barre unique dans l'en-tête de toutes les pages : résultats groupés Contact/Contrat/Devis-Facture/Paiement, navigation directe vers la fiche.
7. **Segments sauvegardés** — table `segments` + CRUD ; barre « Segments » au-dessus du tableau des contacts : appliquer (recherche + filtre « expire sous N jours » côté navigateur), enregistrer la vue courante, supprimer ; segment d'exemple « Clients auto expirant ce mois-ci » créé au premier démarrage.
8. **Notes vocales + fichiers sur la fiche** — colonne `docs.contact_id` ; carte « Notes vocales & fichiers » : enregistrement micro (MediaRecorder → `/api/docs` avec contact_id), fichiers joints, liaison d'un document existant, lecture `<audio>` intégrée, détachement sans suppression.
9. **Notifications push** — Web Push VAPID implémenté sans dépendance (clés ECDSA P-256 générées au premier appel, JWT ES256 `ieee-p1363`, message vide + récupération du contenu par `/api/push/latest` depuis le service worker) ; tables `push_subs`/`push_queue` ; abonnement via bannière discrète (mémorisée), envoi automatique à chaque nouvelle alerte (notify), devis signé, rappels ; bouton « Tester » ; sw.js v5.25 (handlers push + notificationclick).

Nouvelles tables : `templates`, `segments`, `reminders`, `push_subs`, `push_queue` ; nouvelles colonnes : `docs.contact_id`, `contacts.owner`, `invoices.sign_*`. OpenAPI étendue (LibreChat/n8n). Tests d'intégration étendus (modèles, segments, doublons, recherche, signature, rappels, push, stats).

---

## CORRECTIFS v5.24.1 (16 décembre 2026)

1. **« T is not a function » sur la page Paiements** — cause : la fonction de traduction globale `T()` (v5.24 multilingue) était **masquée** dans `V.payments()` par une variable locale `const T = today()` qui porte le même nom. Correction : variable locale renommée `tj` (déclaration + son usage `x.due < tj`). Vérifié : aucune autre fonction n'appelle `T()` tout en déclarant un `T` local (les autres `T` locaux — `tlRender`, `cst`, tableau de bord — n'appellent pas la traduction).
2. **Pièces jointes internes (documents stockés dans le data du CRM)** — le serveur savait déjà les joindre (`mailSend` accepte `attach: [ids]`, `/api/waha/file` accepte `doc_id` depuis longtemps) mais l'interface ne proposait que le téléversement de fichiers externes. Ajout : sélecteur **« Documents du CRM »** avec recherche, réutilisable — bouton dans le **composeur Email** (à côté de « Ajouter des fichiers », la pièce jointe part en pièce jointe SMTP) et bouton dans la **barre de saisie WhatsApp** (à côté du trombone, envoi via WAHA, le texte saisi sert de légende, l'historique se rafraîchit automatiquement).
3. **Suppression d'un utilisateur** — la fonction existait côté serveur (avec gardes : impossible de supprimer son propre compte ni le dernier administrateur actif) mais le bouton était enfoui dans le menu « Actions ». Ajout : boutons directs **Modifier · Désactiver/Réactiver · Supprimer** visibles sur chaque carte utilisateur (confirmation demandée ; les fiches clients, tâches et historiques restent dans le CRM — seul le compte de connexion est supprimé).

Testé : navigateur réel (Paiements s'affiche sans erreur, sélecteur de documents fonctionnel dans email et WhatsApp, boutons utilisateurs actifs) + `npm test` 29/29.

---

## PHASE 1 — SÉCURITÉ (priorité maximale)

### 1.1 Mots de passe et clé API par défaut supprimés
- `resolveSecrets()` (server.mjs) s'exécute **après l'ouverture de la base, avant la création des comptes et avant le démarrage du serveur** : aucune requête ne peut être servie avec des identifiants connus.
- `ADMIN_PASS` absente ou `admin` → mot de passe fort généré (`crypto.randomBytes(12).base64url`, 16 caractères), **affiché une seule fois** dans les logs (encadré), **persisté** dans `settings.admin_pass_generated`. Si le compte admin utilise encore « admin », son mot de passe est mis à jour automatiquement.
- `API_KEY` absente ou `change-me` → clé de 48 caractères hexadécimaux générée, affichée une seule fois, persistée dans `settings.api_key_generated`.
- Les secrets générés ne sont **jamais renvoyés** : exclus de `/api/settings`, de `/api/export` et de tout endpoint.
- Le « secours » de connexion admin (identifiants résolus au démarrage) est **désactivé dès que le mot de passe réel du compte admin change** (page Utilisateurs).

### 1.2 Secret de session
- Fin de la dérivation depuis `ADMIN_USER + ADMIN_PASS` (qui invalidait les sessions à chaque changement de mot de passe).
- Nouvelle source : `SECRET_KEY` (variable Coolify) **ou** secret aléatoire de 48 octets généré une fois et persisté dans `settings.auth_secret`.
- Changer le mot de passe admin n'invalide plus les sessions ; les sessions survivent aux redéploiements (SQLite/PostgreSQL).

### 1.3 Limitation des tentatives de connexion
- `loginGuard` : 5 échecs max par **IP + identifiant** sur 15 minutes (IP réelle via `x-forwarded-for` derrière le proxy Coolify) → **HTTP 429** + en-tête `Retry-After` + message « Trop de tentatives de connexion. Réessayez dans X minute(s). »
- Chaque blocage est **journalisé dans le Journal des erreurs** (source « Connexion ») ; chaque échec aussi (avec l'IP). Compteur remis à zéro au succès. Garde-fou mémoire (5 000 clés max).

### 1.4 En-têtes de sécurité
Appliqués **à toutes les réponses** (HTML, JSON, PDF, icônes…) :
- `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'` — **ne casse ni les scripts inline existants, ni Poppins/Inter (polices Google), ni les logos en data:URL**.
- `X-Frame-Options: DENY` · `X-Content-Type-Options: nosniff` · `Referrer-Policy: same-origin`.
- `Strict-Transport-Security: max-age=15552000; includeSubDomains` si `x-forwarded-proto: https` ou socket TLS directe.

### 1.5 Clé API dans l'URL
- `?key=` / `?token=` **conservés** là où c'est indispensable (webhooks formulaire/alertes/backup/WAHA, MCP, téléchargement de sauvegardes par n8n) mais **marqués dépréciés** : avertissement dans les logs (une fois/heure) + mention dans `/api/config` (`keyUrlDeprecated`) et dans le README.
- `Authorization: Bearer` fonctionne partout où la clé est acceptée (c'était déjà le cas, c'est maintenant la voie recommandée).
- **Masquage** : `maskKey()` applique la clé et `?key=/?token=` → `***` dans `console.error` des erreurs serveur et dans le Journal des erreurs (`logSys`).

### 1.6 Audit XSS — endroits corrigés (liste complète)
Le fichier `index.html` compte **82 usages de `innerHTML`** ; tous ont été passés en revue. La fonction d'échappement globale `e()` existante couvrait déjà la grande majorité ; corrections réelles :
1. `V.aiSess()` — sessions IA de la base (dérivées d'emails) injectées dans `onclick="V.openSess('…')"` → **jsq()**.
2. `V.waRender()` — identifiant de conversation WhatsApp dans `onclick` → **jsq()**.
3. `V.wfFilter()` — **deux** trous : id de workflow n8n dans `onclick="trackerWizard({workflow_id:'…'})"` **et** `location.hash='#wf/${x.id}'` **non échappé du tout** → échappé.
4. `V.wf()` — id de workflow (venant de l'URL) dans le menu déroulant → **jsq()**.
5. `V.exFilter()` — id d'exécution n8n dans `onclick="V.exec('…')"` → **jsq()**.
6. `V.execR()` — workflowId + nœud dans `onclick` → **jsq()**.
7. Page de connexion (server.mjs) — logo de l'entreprise injecté sans échappement dans `innerHTML='<img src="'+c.logo+'"'` → échappement `& " <`.
8. Signatures email (server.mjs) — HTML de la signature **nettoyé** par `sanitizeHtml()` avant tout envoi (suppression de `<script>`, `<iframe>`, `<object>`, `<embed>`, `<form>`, attributs `on*`, URLs `javascript:`/`vbscript:`).
- Corps des emails reçus : stockés en **texte brut** dès la réception (`partText()` retire scripts/styles/balises) et affichés **échappés** (`e(x.body)`) — vérifié, aucun rendu HTML brut des messages entrants. Une option « iframe sandbox » n'était donc pas nécessaire.
- Nouvelle fonction unique `jsq()` (échappement double contexte HTML + chaîne JS) documentée à côté de `e()`.

### 1.7 Audit SQL — identifiants dynamiques
- Points vérifiés : `${t}`/`${r}` du CRUD générique (derrière `F[r]`), `k.map(f => f + '=?')` (colonnes filtrées par `FA[t]`), `WHERE id IN (${ids…})` (ids `parseInt`-filtrés), `LIMIT ${lim}` (numérique via `Math.min`), noms de colonnes personnalisées (paramétrés), dump PostgreSQL (identifiants issus du catalogue système, quotés par `qIdent`).
- Ajout d'un **garde strict** : `IDENT` (regex `^[a-z_][a-z0-9_]*$`) + `identOk(t)` appliqué au début de `insert()` et `update()` ; toute table hors liste blanche lève une erreur avant toute construction SQL.

### 1.8 CSRF
- `csrfOk()` : pour POST/PUT/DELETE authentifiés **par cookie uniquement** (jamais pour `Authorization: Bearer` ni `?key=`), l'`Origin` (sinon `Referer`) doit correspondre à l'hôte servi **ou** à `PUBLIC_URL` → sinon **403**. Client sans origine (curl, n8n, scripts) : passe. Testé : origine étrangère → 403, même origine → 200.

---

## PHASE 2 — BUILD ET QUALITÉ

### 2.9 Dockerfile
- `COPY package.json package-lock.json` + **`npm ci --omit=dev`** (builds reproductibles).
- **Utilisateur non-root** (`USER node`, `/data` et `/app` chownés avant).
- Healthcheck conservé ; `src/`, PWA (manifest, sw.js, offline.html, icônes) et workflows n8n copiés ; `node --check` sur le serveur **et chaque module** au build.

### 2.10 Tests automatiques (`tests/` — `npm test`, node:test, zéro dépendance)
- **Unitaires** (`tests/security.test.mjs`) : scrypt (bon/mauvais mot de passe, sels uniques), blocage après 5 échecs + remise à zéro, `sanitizeHtml` (scripts/iframes/on*/javascript: y compris obfusqués), masquage de clé, `wahaChatId`/`digitsOf`/`persTxt`/`waMsgNorm`, analyse multipart, `htmlText`/`encWord`/`qpEnc`/`smtpBuild`/`mailParse` (accents RFC 2047 + apostrophe U+2019), ZIP (signatures + CRC-32 de référence), CSP.
- **Intégration** (`tests/integration.test.mjs`) : le **vrai serveur** démarre sur un port de test avec **WAHA simulé** (serveur HTTP mock) : en-têtes de sécurité, HSTS en HTTPS, connexion (401 puis cookie), 401 sans auth, Bearer accepté, **CRUD contacts complet**, **CSRF 403**, **429 après 5 échecs**, **permissions par rôle** (utilisateur limité → 403 sur Utilisateurs/Journal/Sauvegarde/Contacts ; utilisateur par défaut → Contacts OK), **envoi groupé WhatsApp mocké** (2 envois personnalisés {prenom}, ignorés sans numéro), **sauvegarde créée et fichier présent**.
- Résultat : **29/29 passent**.

### 2.11 Découpage en modules (comportement inchangé)
- `src/security.mjs`, `src/db.mjs`, `src/mime.mjs`, `src/wahatools.mjs`, `src/zip.mjs`, `src/pdf.mjs` (voir §3.13). `server.mjs` conserve le serveur HTTP, toutes les routes et l'orchestration (entraînement : séparer les routes entrelacées aurait été risqué en une fois — c'est l'étape suivante logique, module par module, avec les tests comme filet).
- Vérifié après découpage : `node --check` partout, démarrage réel, login/CRUD/sauvegarde re-testés.

### 2.12 n8n-envois-masse.json
- **Présent et valide dans le paquet v5.23** (10 nœuds, JSON analysé avec succès) — le README le citait à raison. Il est désormais **embarqué dans l'image Docker** (avec `n8n-autobackup.json`) et whitelisté dans `.dockerignore`, pour ne plus jamais manquer.

---

## PHASE 3 — FONCTIONS POUR POUVOIR VENDRE

### 3.13 PDF devis/factures
- `src/pdf.mjs` : générateur **PDF 1.4 sans aucune dépendance** — logo de l'entreprise (JPEG ou **PNG avec transparence** décodé et ré-encodé, sinon monogramme), coordonnées, bloc client, table des lignes avec **pagination** (15 lignes/page), **TVA réglable**, Total HT/TVA/Total TTC, **conditions de paiement**, numéro + date + échéance, pied de page. Encodage WinAnsi (accents français).
- Endpoints : `POST /api/invoices` (numéro auto `DEV-2026-0001`/`FAC-2026-0001`, total recalculé côté serveur), `PUT`, `GET` (liste filtrée par contact), `DELETE` (CRUD générique avec audit + webhooks), **`GET /api/invoices/:id/pdf`** (Télécharger PDF), **`POST /api/invoices/:id/email`** (envoi SMTP avec le PDF en pièce jointe, passage auto au statut « envoyé », activité sur la fiche). Spécification `/openapi.json` à jour pour n8n/agents.
- Interface : carte **« Devis & Factures »** sur chaque fiche client (liste avec statut/montant/TVA, boutons **Télécharger PDF**, **Envoyer par email**, modifier, supprimer, **Nouveau devis**, **Nouvelle facture** avec éditeur de lignes). Permissions : rubrique **Contacts**.
- Coordonnées de l'entreprise : Paramètres/assistant (settings `company_email`, `company_phone`, `company_address`, `invoice_terms`).
- Vérifié : PDF généré, rendu et contrôlé visuellement (logo, table, totaux exacts : 67 000,50 HT / 12 730,10 TVA 19 % / 79 730,60 TTC).

### 3.14 PWA
- `manifest.webmanifest` (icônes any + maskable 192/512, raccourcis Contacts/Email/WhatsApp), `sw.js` (précache, navigation réseau→cache→hors-ligne, API GET réseau→cache, POST jamais interceptés), `offline.html` stylée, icônes générées.
- `index.html` : liens manifeste/icônes/theme-color + enregistrement du service worker ; serveur : routes `/manifest.webmanifest`, `/sw.js` (`Service-Worker-Allowed: /`), `/offline.html`, `/icons/*`.

### 3.15 Multilingue
- Dictionnaire `I18N` (fr défaut, **en**, **ar**), `T()` sur le menu latéral, les titres de pages, les boutons courants et le chrome ; sélecteur **Paramètres → Langue de l'interface** (mémorisé localStorage + serveur) ; **RTL complet pour l'arabe** (`dir="rtl"` + CSS dédié : barre latérale, tableaux, bulles WhatsApp, code/inputs en LTR).
- Décision assumée : les textes **de fond** (formulaires détaillés, textes d'aide longs) restent français dans cette version — l'infrastructure permet de les ajouter clé par clé sans risque (clé = texte français, repli identique).

### 3.16 WhatsApp — avertissement + API officielle
- Carte WhatsApp des Paramètres : avertissement **« WAHA n'est pas l'API officielle »** (risque de blocage du numéro) avec recommandations anti-blocage concrètes (numéro réchauffé, ~50 messages/jour au début, 1 message/10 s min, contacts connus, varier le contenu, stop en cas d'avertissement).
- **API officielle WhatsApp Business Cloud** prête et activable par variables : `WA_CHANNEL=cloud` + `WA_CLOUD_TOKEN` + `WA_CLOUD_PHONE_ID` (+ `WA_CLOUD_API` optionnel). Routage effectif dans `waSendText` (envoi unitaire **et** groupé), statut dédié dans `/api/waha/status` (`channel: 'cloud'`), erreurs claires si mal configuré ; pièces jointes restent sur WAHA (documenté). WAHA reste le canal par défaut — **aucun comportement changé sans la variable**.

### 3.17 Assistant de première installation
- Détection : `/api/config` renvoie `setupPending` (true tant que `settings.setup_done` ≠ 1). Interface : fenêtre de bienvenue (admin seulement) — **nom de l'entreprise, logo (téléversé et redimensionné), nouveau mot de passe admin (×2, min 6), coordonnées entreprise**, et renvoi pas à pas vers les connexions (Paramètres). Endpoint `POST /api/setup` **admin uniquement**, refusé une fois terminé, « Plus tard » possible (session).
- Testé : setup complet → `setupPending:false`, nouveau mot de passe actif, second appel refusé.

### 3.18 Mode licence (désactivé par défaut)
- `LICENSE_REQUIRED=1` + `LICENSE_SECRET` + `LICENSE_KEY=CLIENT.EXPIRIE(YYYYMMDD).HMAC-SHA256(LICENSE_SECRET, 'CLIENT.EXPIRIE')` (hex). Vérification au démarrage (comparaison à temps constant) : invalide/expirée/absente → **refus de démarrage** avec message explicite ; valide → log « licence valide — client …, expire le … ». Sans `LICENSE_REQUIRED`, une ligne « mode licence désactivé » et comportement strictement identique à la v5.23.
- Testé : clé valide → démarre ; clé absente ou signature fausse → refuse de démarrer.

---

## VARIABLES D'ENVIRONNEMENT NOUVELLES OU MODIFIÉES

| Variable | Statut | Rôle |
|---|---|---|
| `SECRET_KEY` | nouvelle (optionnelle) | secret de session ; sinon généré et persisté en base |
| `ADMIN_PASS` | **comportement modifié** | valeur « admin » refusée → génération automatique affichée une fois |
| `API_KEY` | **comportement modifié** | valeur « change-me » refusée → génération automatique affichée une fois |
| `WA_CHANNEL` | nouvelle (`waha`) | `cloud` = API officielle WhatsApp Business Cloud |
| `WA_CLOUD_TOKEN` | nouvelle (canal cloud) | jeton d'accès Meta |
| `WA_CLOUD_PHONE_ID` | nouvelle (canal cloud) | identifiant du numéro business |
| `WA_CLOUD_API` | nouvelle (optionnelle) | base de l'API Graph (défaut `https://graph.facebook.com/v20.0`) |
| `LICENSE_REQUIRED` | nouvelle (`0`) | `1` = exiger une licence valide au démarrage |
| `LICENSE_KEY` | nouvelle | `CLIENT.EXPIRIE.SIGNATURE` |
| `LICENSE_SECRET` | nouvelle | clé de signature HMAC du vendeur |

Toutes les variables v5.23 restent identiques (`WAHA_URL`, `MAIL_*`, `SMTP_*`, `BACKUP_*`, `POSTGRES_URL`, `N8N_*`, `WA_BULK_MS`, `MAIL_BULK_MS`, `DOCS_MAX_MB`, etc.).

## CE QUI RESTE À FAIRE (versions suivantes)
1. **Traduction intégrale** : étendre le dictionnaire I18N aux textes de fond (formulaires, aides) — l'infrastructure est prête, clé = texte français.
2. **Continuer le découpage** de server.mjs (routes par domaine : contacts, email, WhatsApp, backup) — module par module, avec `npm test` comme filet.
3. **Pièces jointes WhatsApp sur le canal Cloud** (téléversement média de l'API Meta) et **PDF des factures en arabe** (les polices PDF de base ne couvrent pas l'arabe — nécessite une police embarquée).
4. **Finir l'extraction des textes de la page de connexion** vers I18N (elle reste française, la langue se choisit après connexion).
5. Éventuellement : révocation individuelle des sessions (liste côté Paramètres), 2FA pour l'admin.
