# CRM v5.33 — Modifications apportées

> **v5.33.0 — Module Élèves (école de formation) : formations, inscriptions, paiement complet ou par tranches (18 décembre 2026)**
>
> Nouveau module pour les écoles (cas KROMA : élèves + contacts B2B + formations payées complètes ou par tranches). Tout le v5.32 est conservé (navigation par intention, en-têtes contextuels, couche d'expérience, responsive, correctifs v5.31.x).
>
> 1. **Navigation** — nouvelle rubrique **« Élèves »** dans le groupe Clients (icône casquette), après Contacts. Permissions : la rubrique « Élèves » est cochable par compte dans la page Utilisateurs ; les 4 nouvelles tables sont gated côté serveur (`students`).
> 2. **Catalogue de formations** — onglet « Formations » : nom, prix, durée, description, active/inactive. Une formation utilisée par des inscriptions ne peut pas être supprimée (message clair) — on la désactive.
> 3. **Élèves** — fiche complète (nom, prénom, téléphone, WhatsApp, email, statut actif/inactif/diplômé, notes), KPI par élève (encaissé, reste à payer, inscriptions, tranches en retard) et KPI globaux de la rubrique (élèves actifs, encaissé total, reste à payer, élèves en retard).
> 4. **Inscriptions** — « Nouvelle inscription » : formation choisie (prix prérempli, ajustable), mode de paiement :
>    - **« Paiement complet »** → une seule échéance du montant total ;
>    - **« Par tranches »** → nombre de tranches au choix (2–24), **répartition équitable avec le reste non divisible sur la dernière tranche** (8 333 + 8 333 + 8 334 pour 25 000 DA / 3), 1re échéance et écart en jours réglables (défaut 30 j).
> 5. **Échéancier** — chaque inscription affiche ses tranches : montant, échéance, statut (Payée · date · méthode / À venir / **En retard** en rouge dès que la date passe). **« Encaisser »** enregistre la méthode et la date ; l'encaissement est réversible (bouton annuler). **« Régénérer l'échéancier »** redécoupe le **restant dû** (total − tranches déjà payées) sans toucher aux tranches encaissées.
> 6. **Sécurité et cohérence des données** — listes blanches de champs pour les 4 tables, permissions par rubrique vérifiées côté serveur, suppression en cascade (élève → inscriptions → tranches ; inscription → tranches), audit log de chaque création d'inscription et régénération, spec MCP enrichie (les agents IA n8n/LibreChat peuvent créer des élèves, inscriptions et encaisser des tranches).
> 7. **Responsive** — les 3 pages (liste, Formations, fiche) passent le détecteur de débordement à 1280/390/360 : échéanciers convertis en cartes sous 720 px, coupure des emails longs dans les fiches (.row), actions empilées et accessibles.
>
> **Tests : 46/46 réussis. Validation navigateur : scénario complet réel (2 formations, 2 élèves, 1 inscription par tranches + 1 complet, encaissement tranche 1, régénération d'échéancier 16 667 DA → 2 tranches) + 9 contrôles responsive × 0 défaut (voir RAPPORT-V5.33.md).**


> **v5.32.0 — Navigation par intention + en-têtes contextuels + couche d'expérience (18 décembre 2026)**
>
> Réponse au plan de correction recommandé après l'audit statique v5.31.2. **Tous les correctifs v5.31.x sont conservés** (grilles `minmax(0,1fr)`, retours à la ligne des boutons, menus détachés au viewport, défilement réel de la doc API, coupure des identifiants longs, saisies 16 px, modales plein écran). Conformément à la demande, la refonte visuelle reste dans le prolongement de l'ancien design (aucun retour de la couche v5.30.2 retirée), mais ajoute la couche d'expérience demandée :
>
> 1. **Navigation par intention** — la barre latérale est réorganisée par objectif utilisateur : **Pilotage** (Accueil, Tâches, Agenda), **Clients** (Contacts, Alertes, Contrats, Paiements), **Communication** (Email, WhatsApp, Modèles de messages), **Automatisation** (Automatisations n8n, Instructions du chatbot + les **Suivis n8n** désormais *à l'intérieur* de la rubrique, en sous-bloc en retrait), **Données** (Documents, Sites et ressources, Assistant IA, Base de connaissances IA), **Administration** (Utilisateurs, Journal système).
> 2. **Intitulés explicites** — « Dashboard n8n » → « Automatisations n8n », « Modèles » → « Modèles de messages », « Consignes du chatbot » → « Instructions du chatbot », « Mémoire IA » → « Base de connaissances IA », « Sites et apps » → « Sites et ressources », « Journal des erreurs » → « Journal système » (barre latérale, titres de pages, gestion des permissions et dictionnaires EN/AR mis à jour).
> 3. **En-têtes contextuels** — chaque page affiche désormais une **phrase d'objectif** sous son titre (référentiel `PGSUB` ; la vue garde la possibilité de passer sa propre phrase), et les écrans complexes reçoivent un bouton **« ? »** ouvrant une aide courte bornée au viewport (`PGHELP`) : Accueil, Contacts, Contrats, Paiements, n8n, Instructions du chatbot, Base de connaissances IA, Email, WhatsApp, Documents, Utilisateurs, Journal système, Paramètres.
> 4. **Hiérarchie visuelle** — jetons d'espacement `--s1…--s4` (8/12/16/24 px), titres de page renforcés (22 px), contenu principal borné à 1280 px, boutons secondaires (`.s`) sur fond doux, **focus visible** au clavier, états vides plus lisibles, formulaires en colonne simple avec libellés au-dessus (déjà le cas) et **erreur d'enregistrement affichée DANS le formulaire** (carte rouge `#ferr` + bouton verrouillé pendant l'envoi) au lieu d'une fermeture silencieuse.
> 5. **Responsive** — sous 720 px les **tableaux principaux deviennent des cartes** « LIBELLÉ : valeur » (libellés copiés des `<th>` par `tblCards()`, hors modales et hors tableaux à `colspan`), **zones tactiles ≥ 44 px** sous 640 px (liens de navigation, boutons, onglets), tiroir latéral déjà présent sous 980 px (couvre le seuil 900 px demandé), l'action principale reste accessible via la barre d'en-tête collante.
> 6. **Défauts résiduels trouvés et corrigés par la validation navigateur** (détail dans RAPPORT-V5.32.md §2.1) : lignes flex inline `min-width:220px+` qui débordaient sous 480 px (Modèles, Paramètres, WhatsApp), champ sans `max-width` (débordement 236 px), jetons incassables des tableaux POP3/doc API (94–124 px), bouton « Vider » du Journal avec classe icône + texte, tableau des sauvegardes rendu en asynchrone jamais converti en cartes (`MutationObserver` ajouté), placeholder de recherche tronqué à 390 px.
>
> **Validation : 76 contrôles page×viewport (19 pages × 1280/834/390/360) + 8 états superposés (tiroir, menus déroulants, cloche, modale, erreur en formulaire, aide « ? », thème sombre) → 0 défaut restant. Tests : 46/46 réussis. Méthode et captures : RAPPORT-V5.32.md §2.**


> **v5.31.2 — Audit visuel complet : zéro défaut d'affichage (18 décembre 2026)**
>
> Audit automatisé de **toutes les pages × 4 tailles d'écran** (ordinateur 1280, tablette 834, iPhone 390, Android 360), y compris états superposés (menus déroulants, cloche de notifications, modales, onglets des fiches) : **220 contrôles** par un détecteur de défauts (débordements hors écran, textes coupés, chevauchements réels comparés par fragments de texte, polices illisibles, cartes collées, scroll horizontal de page). **0 défaut restant après correction.**
>
> Causes racines corrigées (aucun masquage `overflow:hidden`) :
> - **Grilles `1fr`** (`.g2`, `.grid`, `.two`, `.rcards`, `.kpis`, grille `body`) : un `1fr` = `minmax(auto,1fr)` refuse de rétrécir sous la largeur de son contenu → scroll horizontal sur mobile. Remplacées par **`minmax(0,1fr)`** — les cartes se contractent (le calendrier 7 colonnes tient désormais dans 360 px).
> - **Boutons d'action `.fa`** : sans retour à la ligne, `justify-content:flex-end` faisait déborder les rangées **à gauche** (hors écran). Ajout de `flex-wrap:wrap`.
> - **Documentation API (`details.doc`)** : `overflow:hidden` rendait le contenu **inaccessible** (exemples `curl` et tableaux coupés). Dé-maské en `overflow-x:auto` + coupure des mots longs (`overflow-wrap:anywhere`) — les URL se replient proprement.
> - **Tableaux** : les tokens longs (URL, identifiants) peuvent se couper (`.tw td { overflow-wrap: break-word }`) au lieu de traverser la cellule voisine.
> - **Composeur WhatsApp** : les listes déroulantes prenaient la largeur de leur option la plus longue → contraintes à `width/max-width:100%`.
> - **Calendrier** : libellés d'événements passés de 9,17 px (petit texte hérité) à **10,5 px**.
> - En-têtes de cartes et rangées de puces : `flex-wrap:wrap` préventif (`.hd`, `.chips`) ; conteneurs de page `min-width:0`.
>
> Le détecteur d'anomalies (scripts/visual_audit.js + run_audit.mjs) est conservé pour les prochains contrôles. **Tests : 46/46 réussis.**

> **v5.31.1 — Retour sur l'ancien design (18 décembre 2026)**
>
> À la demande du client (« j'aime pas le nouveau design, on revient sur l'ancien ») : **l'intégralité du design v5.30.2 est restaurée** (couche CSS v5.31 retirée, tableau de bord, fiche contact, chronologie, documents en cartes, modèles, composeur WhatsApp — tout est revenu à l'aspect d'origine). Seuls les **correctifs fonctionnels** demandés explicitement sont conservés :
> - menus déroulants positionnés et bornés au viewport (détachés vers `<body>` — le `backdrop-filter` de l'en-tête ne les décale plus) ;
> - cloche de notifications : données fraîches à chaque ouverture, « marquer lu » par item, badge toujours synchrone ;
> - sous-titre en double « aux contacts cochés, sinon à tout le groupe » supprimé ;
> - aperçu des documents dans le CRM (bouton sur chaque carte + serveur `inline` pour PDF/images) ;
> - composeur WhatsApp d'envoi seul avec insertion de modèles et pièces jointes (plus de conversations) ;
> - personnalisation des indicateurs avec réordonnancement et préférences conservées ;
> - ergonomie mobile minimale sans retouche esthétique (saisies 16 px anti-zoom iOS, modales plein écran, tableaux et onglets défilables) ;
> - test agenda visant un jour de semaine (fin de l'échec du vendredi).
>
> La refonte écartée reste disponible dans `crm-v5.31.0-refonte-attio/` si vous souhaitez récupérer un élément précis. **Tests : 46/46 réussis, 0 échec.**

> **v5.31.0 — Refonte UX/UI complète (18 décembre 2026)**
>
> Refonte inspirée d'Attio et Twenty CRM, validée au navigateur sur desktop et mobile (375 px) :
> - **Menus déroulants corrigés définitivement** — cause réelle trouvée : le `backdrop-filter` de l'en-tête de page fait de lui le containing block des `position:fixed` (et l'ancrage `right:0` faisait sortir les menus de l'écran). Les menus sont maintenant détachés vers `<body>`, positionnés et bornés au viewport (double passe de clamp) — visibles et lisibles partout, testés en boucle.
> - **Notifications** — la cloche recharge les données fraîches à chaque ouverture (plus de cache périmé), badge et liste toujours synchrones, « marquer lu » par item, « tout marquer lu », rendu défensif. Testé : badge 3 → 3 affichées → marquer lu → badge 2.
> - **Tableau de bord refait** — bandeau d'indicateurs personnalisables (cocher/décocher, réordonner par flèches, réinitialiser), alertes + tâches du jour à gauche, chiffres clés + activité + n8n à droite. Préférences conservées par compte (`prefs/dash`) — persistance vérifiée.
> - **Fiche contact réorganisée** — carte identité (avatar, badges, statut), actions Email/WhatsApp/Fichier en évidence, bandeau de 4 KPI cliquables qui ouvrent les onglets, champs compacts, carte Rendez-vous toujours visible avec actions, notes vocales et fichiers en lignes compactes avec lecteur audio.
> - **Chronologie compacte** — groupée par jour, timeline verticale, heures visibles, fini les espaces perdus.
> - **Documents** — grandes cartes remplacées par une liste compacte (badge de type, taille/date, aperçu + téléchargement + déplacer + renommer + supprimer directs) ; **prévisualisation dans le CRM** (images, PDF, vidéo, audio — le serveur sert ces fichiers en `inline`), recherche et dossiers conservés.
> - **Modèles de messages** — liste compacte avec recherche (nom + contenu), canal visible (Email/WhatsApp), aperçu du texte, actions directes ; rappels automatiques repliés.
> - **WhatsApp = interface d'envoi seule** — composeur moderne (destinataires contact/dossier/tous, insertion de modèle, IA, pièce jointe, document du CRM, envoi), derniers messages reçus, journal et règles compactes ; plus aucune conversation affichée.
> - **Doublon supprimé** — le sous-titre « aux contacts cochés, sinon à tout le groupe » n'apparaît plus deux fois dans les actions de groupe.
> - **Mobile (iPhone / Android)** — couche CSS complète ≤ 640 px : modales plein écran (en-tête et pied ancrés), saisies 16 px (plus de zoom iOS), tableaux à défilement horizontal maîtrisé, KPI en 2 colonnes, onglets défilants, actions de fiche en grille, popup notifications en feuille — aucun débordement vérifié sur Accueil, Contacts, fiche, Documents, WhatsApp à 375 px.
> - **Agenda** — le test de réservation vise désormais un jour de semaine (l'agenda est fermé le week-end par défaut : le test échouait chaque vendredi).
> - **Tests** : 48 au total, 46 réussis, 0 échec (3 exécutions consécutives stables ; 2 ignorés = PostgreSQL réel indisponible, comme avant).

> **v5.30.2 — Clés VAPID d'environnement réellement utilisées (17 décembre 2026)**
>
> **« Clés VAPID invalides » malgré des variables correctes** : la clé privée d'environnement est un scalaire base64url brut de 32 octets, mais le serveur tentait un `JSON.parse` (format JWK JSON) → échec systématique. Et « Provided applicationServerKey does not match » : le navigateur gardait l'ancien abonnement signé avec les clés de la base. Corrections :
> - **`vapidOf`** : les variables `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` ont **priorité absolue** — `push_pub`/`push_priv` de la base sont ignorés dès qu'une clé privée d'environnement existe. La clé privée scalaire est convertie en JWK `{kty:'EC', crv:'P-256', d, x, y}` avec x = octets 1-32 et y = 33-64 de la clé publique (après l'octet 0x04) ; publique dérivée de `d` si `VAPID_PUBLIC_KEY` est absente ; l'ancien format JSON JWK reste accepté. Cohérence de la paire vérifiée (journalisée, non bloquante).
> - **`sendPush`** : plus de `JSON.parse` aveugle — utilise le JWK objet normalisé ; en cas d'échec, la **raison exacte** (quelle clé, pourquoi, nombre d'octets reçus) est affichée dans le test et journalisée dans `sys_log`.
> - **`index.html pushOn`** : avant `subscribe()`, l'ancien abonnement est supprimé (serveur puis navigateur) — plus d'erreur « applicationServerKey does not match » après un changement de clés.
> - **Tests** : 48 tests, 46 réussis, 0 échec (2 ignorés = PostgreSQL réel indisponible, comme avant) — deux serveurs enfants lancés avec les variables d'environnement : la clé publiée est exactement `VAPID_PUBLIC_KEY`, l'envoi est signé et accepté (mock 201), et une clé mal formée donne la raison précise (quelle clé, 32 octets attendus) au lieu du message générique.

> **v5.30.1 — Notifications push : envoi corrigé, diagnostics clairs (17 décembre 2026)**
>
> **Pourquoi « Aucun appareil abonné » s'affichait alors que l'appareil était enregistré** : le serveur envoyait un POST **sans payload** au service push — Apple (web.push.apple.com) refuse toute requête sans corps chiffré, Google (FCM) aussi — donc 0 envoi réussi, et l'interface confondait « 0 envoyé » avec « 0 appareil ». Deux corrections :
> - **Le serveur chiffre maintenant le payload** (RFC 8291 + RFC 8188 « aes128gcm », sans dépendance : ECDH P-256, HKDF-SHA256, AES-128-GCM via node:crypto). Constantes de dérivation **validées contre deux implémentations de référence** (web-push node et http_ece python) **dans les deux sens** : leur chiffré se déchiffre avec ce code et réciproquement (banc `scripts/v531_oracle.js`). Le service worker affiche `event.data.json()` directement (fallback `/api/push/latest` conservé).
> - **Le test est honnête** : `POST /api/push/test` renvoie `total` (appareils réellement abonnés), `sent` (envois acceptés par le service) et `errors` (statut HTTP + message du service, journalisé dans `sys_log`) — le bouton n'affiche « Aucun appareil abonné » que si `total = 0`, sinon « Envoyée à N sur M » avec la raison du refus. Le test ignore désormais les préférences de notification (action explicite). Les abonnements périmés (404/410) restent purgés automatiquement.
> - **Tests** : 47 tests, 45 réussis, 0 échec (2 ignorés = PostgreSQL réel indisponible, comme avant) — dont un service push factice qui **déchiffre le payload comme un navigateur** (title/url vérifiés), vérifie `Content-Encoding: aes128gcm` + signature VAPID sur chaque envoi, les diagnostics 403/410 et la purge automatique.

> **v5.30.0 — Assistant IA : contrôle total du CRM via MCP (17 décembre 2026)**
>
> Le serveur MCP passe à **72 outils** (les 53 précédents inchangés) avec **29 nouveaux** qui donnent à l'assistant IA le même pouvoir que l'interface : **suppressions** (`delete_contact`, `delete_task`, `delete_contract`, `delete_payment`, `delete_invoice`, `delete_folder`, `delete_template`, `delete_segment`, `delete_appointment`, `delete_doc` — toutes avec **confirm: true obligatoire**), **rendez-vous** (`list_appointments`, `update_appointment` — statut prévu|fait|annulé|absent, replanification), **alertes** (`update_alert` — lue/résolue), **documents** (`list_docs`, `delete_doc`), **WhatsApp automatique** (`list_wa_rules`, `create_wa_rule`, `update_wa_rule`, `delete_wa_rule`, `list_wa_queue`, `run_wa_queue`, `set_wa_paused`), **gestion des utilisateurs** (`list_users`, `create_user`, `update_user`, `delete_user` — réservé admin, confirm obligatoire, dernier admin protégé), **réglages** (`get_settings` sans aucun secret, `update_settings` sur liste blanche avec confirm), **historique complet** (`get_contact_history`) et **recherche globale** (`search_all` : contacts, contrats, devis/factures, paiements). Chaque action reste tracée dans `audit_log` avec « via MCP », les erreurs sont claires en français, `serverInfo.version` = 5.30.0.

> **v5.29.0 — Fiche contact allégée + serveur MCP étendu (17 décembre 2026)**
>
> ① **Fiche contact** : le mini-dashboard « En bref » (tâches, alertes, contrats, paiements) est **remonté en tête de fiche** — il était repoussé en bas par la grande carte d'identité. Les textes d'explication sont supprimés ou raccourcis (Rendez-vous, Devis & Factures, Chronologie, documents, désinscription WhatsApp).
>
> ② **Serveur MCP** : **19 nouveaux outils** (43 au total, les existants inchangés) — `list_invoices`, `get_invoice`, `create_invoice` (lignes + TVA, numéro et total automatiques), `update_invoice`, `send_invoice_email` (PDF en pièce jointe), `get_invoice_pdf_url`, `create_contract`, `update_contract`, `create_payment`, `update_payment` (statut « payé » → date du jour), `send_whatsapp`, `send_whatsapp_bulk` (dossier ou liste d'ids, plafond `WA_DAILY_MAX`, pause `WA_BULK_MS`, **confirm: true obligatoire**), `list_templates`, `create_template`, `send_template` (variables remplacées, email et/ou WhatsApp), `list_segments`, `list_reminders`, `create_reminder_rule` (**confirm: true**), `get_dashboard` (CA du mois, primes à encaisser, contrats ≤ 30 j…). Règles : permissions alignées sur les routes HTTP, erreurs claires en français, **chaque écriture tracée dans audit_log avec « via MCP »**, plafond quotidien d'envois WhatsApp appliqué (comptage `wa_msgs` du jour), `capabilities.tools.listChanged: true`, `serverInfo.version` = 5.29.0. Les helpers `invoiceNum`/`invoicePdf` passent au niveau module (partagés HTTP + MCP).

> **v5.28.0 — WhatsApp sans chat, dashboard KPI personnalisable, notes vocales réparées, modèles simplifiés, Web Push complet (17 décembre 2026)**
>
> ① **WhatsApp sans discussion** : l'onglet WhatsApp n'est plus un chat — écran d'**envoi** (contact, dossier ou tous + bouton ✨ IA) et carte **« Derniers messages reçus »** (un dernier message par contact, via `GET /api/waha/lastin`, avec lien vers la fiche). Le bouton « WhatsApp » d'une fiche pré-remplit le destinataire de l'envoi (`waGo` → `window._SO_PRE`), plus aucune conversation ouverte. Les règles automatiques restent accessibles dans l'écran d'envois.
>
> ② **Tableau de bord personnalisable** : bouton « Personnaliser les indicateurs » sur l'accueil — **10 KPI** cochables (contacts, tâches, alertes, CA du mois, primes à encaisser, contrats ≤ 30 j, paiements en retard, taux de renouvellement, échéances, commerciaux), choix **mémorisé par utilisateur** (`POST/GET /api/prefs/dash`, clé settings `dash_kpis_<user>`, ids strictement validés `[a-z0-9_]{1,20}`).
>
> ③ **Notes vocales réparées** (on les voyait sans pouvoir rien faire) : le fichier audio était servi en `attachment` **sans plages Range** — Safari/iOS refusait la lecture. Désormais : `inline` pour l'écoute, **Accept-Ranges + 206 Content-Range** (obligatoire sur iPhone), **bouton Télécharger** sur chaque note (`?dl=1` → attachment), et enregistrement en **audio/mp4 d'abord** (lisible sur iPhone) puis webm.
>
> ④ **Modèles de messages simplifiés** : la configuration des rappels passe en bloc replié « réglages avancés » ; chaque modèle = nom + canal + aperçu du texte + Modifier/Supprimer ; le formulaire est réduit à Nom / Canal / Objet / Message avec **variables cliquables** ({prenom}, {echeance}…) insérées au curseur.
>
> ⑤ **Web Push complet** (l'existant v5.25 était partiel et **silencieusement cassé**) : correction du bug latent — la clé privée JWK était passée en **chaîne JSON** à `crypto.createPrivateKey` → aucun push n'était jamais parti ; désormais `JSON.parse(priv)`. Ajouts : clés via variables Coolify **`VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`** (sinon générées, comme avant) ; **`POST /api/push/unsubscribe`** ; **préférences par utilisateur** (`GET/POST /api/push/prefs` : échéances, tâches, alertes, envois groupés) ; **déclencheurs** : échéances contrats et paiements **J-7/J-3/J** (canal « push » anti-doublon dans `reminders`), **nouvelle tâche**, **fin d'un envoi groupé WhatsApp** (nouvelle alerte existait déjà) ; `push_queue` gagne une colonne **`url`** (migration ALTER sûre, SQLite + PG) et `/api/push/latest` la renvoie → le clic sur la notification **ouvre la bonne page** (contrats, tâches, alertes…). **sw.js v5.28** : **aucune réponse `/api/*` mise en cache**, purge de **tous** les caches demandée par l'app **à la déconnexion** (et à l'expiration de session), cache renommé `crm-v5.28` (nettoie les anciens). **Paramètres → Notifications push** : bouton « Activer les notifications sur cet appareil », état (activées / refusées / non supportées / HTTPS requis), bouton Tester, choix des notifications reçues, et explication **iPhone (iOS 16.4+, Ajouter à l'écran d'accueil)**. Contenu minimal sans donnée sensible. La lib npm `web-push` n'est pas nécessaire : VAPID ES256 est implémenté sans dépendance (aucun ajout à package-lock). **Nettoyage automatique** des abonnements expirés (404/410) : existant, désormais testé de bout en bout.
>
> **Tests** : `npm test` — **44 tests**. Nouveau test v5.28 avec de **vraies clés VAPID P-256** et un faux service de push (201/410) : clé publique, abonnement, test (1 appareil notifié), `latest` avec url, nettoyage 410, désabonnement, préférences push, prefs dashboard (ids invalides rejetés), `waha/lastin`.

> **v5.27.0 — Assistant IA OpenRouter (17 décembre 2026)** : génération du texte des **emails** et des **messages WhatsApp** par un LLM via OpenRouter. ① **Paramètres → « Assistant IA (OpenRouter) »** : collez votre clé ([openrouter.ai/keys](https://openrouter.ai/keys)), choisissez le modèle (défaut `openai/gpt-4o-mini`, conseils `anthropic/claude-3.5-haiku`) — la clé peut aussi venir des variables Coolify `OPENROUTER_KEY` / `OPENROUTER_MODEL`, elle n'est jamais réaffichée (`settings` GET la retire, `cfg` ne renvoie qu'un booléen `aiKeySet`). ② **Nouvel email** : champ « Consigne pour l'IA (optionnel) » + bouton « ✨ Générer avec l'IA » au-dessus de l'objet → remplit **objet + corps** en tenant compte du **nom, prénom, société, formation, statut, email, téléphone, commentaires et notes du contact** (le contact est passé automatiquement quand on écrit depuis sa fiche). ③ **WhatsApp** : bouton ✨ dans la barre de conversation (utilise le contact lié au chat) et dans « Envoi maintenant » du mode envoi-seul — un petit dialogue recueille la consigne puis place le texte dans la zone de message, à relire avant envoi. ④ **API** : `POST /api/ai/generate` `{kind:'email'|'wa', contact_id?, note?, to?}` → `{ok, subject?, body, model}` (auth requise ; 400 sans clé ; 502 avec l'erreur OpenRouter, journalisée dans `sys_log` ; timeout 45 s ; parse tolérant de la réponse JSON du modèle avec repli « première ligne = objet »). ⑤ **Test d'intégration** ajouté à `npm test` (43 au total) : un mock OpenRouter vérifie que le **prénom du contact est bien transmis au modèle**, que la clé n'est jamais renvoyée par l'API, et les cas 401/400.

> **v5.26.1 — Correctif PostgreSQL (17 décembre 2026)** : le déploiement PostgreSQL plantait avec « syntax error at or near "user" » — `user` est un mot réservé PostgreSQL et la colonne des tables `push_subs` / `push_queue` portait ce nom. Correctif : ① colonne renommée **`uname`** dans le schéma ET dans toutes les requêtes (INSERT/SELECT/WHERE + filtre JS de `sendPush`) ; ② **migration sûre** : au démarrage, si une base existante (SQLite ou PostgreSQL) a encore la colonne `user`, elle est renommée `uname` sans perdre les abonnements ni la file de notifications (vérification `information_schema` côté PG, `PRAGMA table_info` côté SQLite) ; ③ **balayage complet** du schéma (34 tables, toutes les colonnes DDL/INSERT/SET/WHERE/ORDER BY) : `user` était le seul mot réservé PostgreSQL utilisé — les noms proches (`users`, `from_addr`, `to_name`, `start`, `status`…) ne sont pas réservés ; ④ **tests PostgreSQL réels** ajoutés (`tests/pg.integration.test.mjs`, exécutés par `npm test`) : démarrent le serveur contre un vrai PostgreSQL — base **vide** (34 tables créées, aucune colonne `user`, contact/RDV/abonnement push fonctionnels) et base **« v5.23 » déjà remplie** (colonne `user` d'époque renommée sans perte, colonnes récentes ajoutées par ALTER, tables récentes créées, anciennes données visibles via l'API, nouvelles écritures OK). Moteurs acceptés, par ordre de préférence : `POSTGRES_TEST_URL` (PG externe), `docker run postgres:16`, paquet `embedded-postgres` (binaires PostgreSQL réels, devDependency) ; sans moteur, les tests PG sont sautés proprement. Total : **42 tests** (40 SQLite + 2 PostgreSQL).

> **v5.26.0 — Documents organisés, agenda de RDV (chatbot), WhatsApp « envoi seul » (17 décembre 2026)** : ① **Dossiers de documents** — créez des dossiers dans la rubrique Documents, téléversez directement dedans ou déplacez les fichiers (bouton dossier sur chaque document), suppression d'un dossier sans jamais supprimer les fichiers ; ② **Correction de l'erreur « T is not a function »** — deux variables locales nommées `T` (accueil et page Tâches) masquaient la fonction de traduction ; renommées `TD` — les pages Tâches et Accueil s'ouvrent de nouveau ; ③ **Agenda de rendez-vous** — nouvelle rubrique « Agenda » (perm. dédiée) : vue mensuelle cliquable, créneaux libres calculés d'après vos horaires d'ouverture (lun-ven 9h-17h par défaut, créneaux 30 min), RDV liés aux clients, statuts prévu/fait/annulé, RDV affichés sur la fiche client. **Le chatbot peut regarder les disponibilités et prendre des RDV** : webhook public `/api/hooks/cal/<token>` (action `slots` puis `book`, contact créé automatiquement si inconnu, créneau occupé refusé avec alternatives) + outils MCP `cal_slots` / `cal_book` (LibreChat, Claude, agents n8n) + lien affiché dans Agenda et Consignes du chatbot ; ④ **WhatsApp mode « envoi seul »** — variable `WA_SEND_ONLY=1` : plus aucune lecture des conversations (ni synchronisation, ni `/api/waha/chats`, ni `/api/waha/history`, ni webhook entrant), l'onglet devient un écran **« Envois WhatsApp »** : état de la connexion (vérifié au maximum toutes les 60 s), envoi à un contact / un dossier / tous, journal des envois (contact, date, texte, état envoyé/échec/ignoré + raison), messages programmés et automatiques ; ⑤ **Messages automatiques** — règles « X jours avant l'échéance d'un contrat », « X jours avant un paiement », « à la création d'un contact » avec modèle ({prenom} {nom} {echeance} {montant} {contrat}), heure d'envoi et jours autorisés réglables, file d'attente traitée par un seul worker (pause `WA_BULK_MS` entre chaque message, plafond quotidien `WA_DAILY_MAX` défaut 50), déduplication stricte (jamais deux messages pour la même règle et le même objet), **disjoncteur** : 5 échecs consécutifs mettent la file en pause avec alerte critique + entrée au Journal des erreurs, reprise manuelle ; ⑥ **Désinscription** — case « Ne plus contacter par WhatsApp » sur la fiche : les envois groupés et automatiques ignorent ces contacts (état « ignoré : désinscrit ») ; ⑦ Fonctionne avec WAHA (moteur **NOWEB recommandé**, `WAHA_STORE_ENABLED` inutile) et avec le canal officiel **WhatsApp Cloud**. Tests : 40 au total (sans lecture WAHA en envoi-seul, déduplication, plafond, désinscription, disjoncteur, agenda/chatbot).

> **v5.25.0 — neuf fonctions nouvelles (17 décembre 2026)** : ① **Rappels d'échéances automatiques** — à J-30, J-15 et J-7 avant l'expiration d'un contrat ou d'un paiement, un email et/ou un WhatsApp part au client tout seul (moteur au démarrage + toutes les heures + à chaque visite, anti-doublon par objet/jour/canal, historique visible, bouton « Tester maintenant ») ; ② **Modèles de messages** (relance, bienvenue, renouvellement) avec variables {prenom}, {nom}, {echeance}, {montant}, {contrat}, {entreprise} — nouvelle rubrique « Modèles » + bouton « Relancer » sur chaque contrat/paiement (aperçu modifiable, choix email/WhatsApp) ; ③ **Tableau de bord chiffré** sur l'accueil — CA encaissé du mois, primes à encaisser, contrats expirant sous 30 jours, taux de renouvellement (6 mois), performance par commercial (nouvelle colonne « owner » = créateur du contact) ; ④ **Détection des doublons** — à l'import CSV (déjà en v5.23, améliorée : rapprochement par suffixe de téléphone) ET à la création/modification manuelle d'une fiche (avertissement avec la fiche en cause, création possible quand même) ; ⑤ **Signature électronique des devis** — bouton « Signature » génère un lien public sécurisé (token 128 bits), le client l'ouvre, entre son nom, accepte ou refuse, le devis passe à « accepté » et l'équipe reçoit l'alerte + la notification ; ⑥ **Recherche globale** — une seule barre dans l'en-tête (clients, contrats, devis/factures, paiements), résultats groupés, clic = ouverture de la fiche ; ⑦ **Étiquettes et segments sauvegardés** — barre « Segments » dans le tableau des contacts, enregistrez n'importe quelle vue, segment d'exemple « Clients auto expirant ce mois-ci » fourni ; ⑧ **Notes vocales et pièces jointes sur la fiche client** — enregistrement micro (MediaRecorder) et fichiers attachés à la fiche (nouvelle colonne contact_id des documents), lecture audio intégrée, liaison d'un document existant ; ⑨ **Notifications push** — Web Push VAPID sans dépendance (clés générées automatiquement), bannière d'activation, alertes poussées sur le téléphone (nouvelle alerte, devis signé, rappels envoyés).

> **v5.24.1 — correctifs d'usage (16 décembre 2026)** : ① page **Paiements** réparée (une variable interne masquait la fonction de traduction — erreur « T is not a function ») ; ② **pièces jointes internes** : dans le composeur **Email** et dans la barre de saisie **WhatsApp**, un nouveau bouton « Documents du CRM » permet de joindre directement un fichier déjà stocké dans l'onglet Documents (dossier data), avec recherche — plus besoin de le retéléverser (WhatsApp : bouton à côté du trombone, le message saisi sert de légende) ; ③ page **Utilisateurs** : **Modifier / Désactiver / Supprimer** sont désormais des boutons directs visibles sur chaque carte (suppression refusée pour votre propre compte et pour le dernier administrateur actif ; les fiches clients et historiques restent conservés).

Version 5.24.0 (corrigée en 5.24.1), construite sur la v5.23. **Toutes les fonctions existantes sont conservées** — trois chantiers : **la sécurité** (priorité maximale), **la qualité du build et les tests**, et **les fonctions pour pouvoir vendre** (PDF devis/factures, PWA, multilingue, WhatsApp officiel en option, assistant de première installation, licences). Le code serveur est désormais découpé en modules (`src/`) et couvert par des tests automatiques (`npm test`).

## 1. Sécurité — plus jamais d'identifiants par défaut

- **Mots de passe et clé API générés au premier démarrage** : si `ADMIN_PASS` est absente ou égale à « admin », ou si `API_KEY` est absente ou égale à « change-me », le CRM génère des valeurs fortes (crypto aléatoire), les **affiche UNE SEULE FOIS** dans les logs du conteneur et les **enregistre en base** (table settings, jamais renvoyées par l'API). Un compte admin encore protégé par « admin » bascule automatiquement sur le nouveau mot de passe. Le serveur ne démarre plus jamais en production avec des identifiants connus.
- **Secret de session indépendant du mot de passe** : le cookie de session est signé avec la variable `SECRET_KEY` si elle est définie, sinon avec un **secret aléatoire généré une fois et persisté en base**. Changer le mot de passe admin n'invalide plus les sessions de façon inattendue, et un redéploiement ne déconnecte plus tout le monde.
- **Limitation des tentatives de connexion** : maximum **5 échecs par IP + identifiant sur 15 minutes**, puis blocage temporaire **HTTP 429** avec un message clair (« Réessayez dans X minutes ») et journalisation de chaque blocage dans le **Journal des erreurs**. Le compteur retombe à zéro à la première connexion réussie.
- **En-têtes de sécurité sur toutes les réponses** : `Content-Security-Policy` (adaptée à l'appli — scripts et styles inline conservés, polices Google/Poppins autorisées, framing interdit), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, et `Strict-Transport-Security` dès que la requête arrive en HTTPS.
- **Clé API dans l'URL marquée dépréciée** : `?key=` / `?token=` continuent de fonctionner (webhooks, MCP) mais le CRM le signale dans les logs et privilégie désormais `Authorization: Bearer`. Les clés sont **masquées** (`***`) dans tous les logs serveur. Les secrets générés ne sortent jamais par `/api/settings` ni `/api/export`.
- **Protection CSRF** : toute requête POST/PUT/DELETE authentifiée **par cookie** est refusée (403) si l'en-tête `Origin` (ou `Referer`) ne correspond pas à l'hôte servi ou à `PUBLIC_URL`. Les accès par clé API (n8n, agents) ne sont pas concernés.
- **Audit XSS** : une fonction de nettoyage serveur (`sanitizeHtml`) supprime scripts, iframes, attributs `on*` et URLs `javascript:` du HTML entrant (signatures des emails) ; la page de connexion échappe le logo ; côté interface, une fonction d'échappement unique `jsq()` protège les valeurs de la base injectées dans des gestionnaires `onclick` (sessions IA, conversations WhatsApp, identifiants n8n…). Le corps des emails reçus reste stocké en **texte brut** (déjà nettoyé à la réception) et affiché échappé.
- **Audit SQL** : tous les noms de tables/colonnes construits dynamiquement passent désormais par une **liste blanche stricte** (`F`/`FA` + garde `identOk` avant toute construction SQL) ; les valeurs restent paramétrées.

## 2. Build et qualité

- **Dockerfile reproductible** : `package-lock.json` copié et `npm ci --omit=dev`, exécution sous un **utilisateur non-root** (le volume `/data` lui appartient), healthcheck conservé, nouveaux fichiers copiés (modules `src/`, PWA, workflows n8n), vérification syntaxique du serveur **et** des modules au build.
- **Tests automatiques** (`tests/`, `node:test`, sans dépendance ajoutée) : `npm test` — mots de passe (scrypt), blocage après 5 échecs, sanitize HTML, masquage de clé, normalisation WhatsApp, analyse multipart, MIME/email, ZIP de sauvegarde, CSP ; et en intégration : démarrage réel du serveur, connexion (401/cookie), CRUD contacts, **403 par rôle**, CSRF (403), **envoi groupé WhatsApp avec WAHA simulé (mock)**, création de sauvegarde. 29 tests, tous verts.
- **Découpage en modules** (sans changement de comportement) : `src/security.mjs` (hachage, anti-bruteforce, CSRF, sanitize, en-têtes), `src/db.mjs` (PostgreSQL/SQLite + helpers + whitelist), `src/mime.mjs` (décodage POP3 + construction SMTP), `src/wahatools.mjs` (numéros, personnalisation, multipart), `src/zip.mjs` (sauvegardes ZIP), `src/pdf.mjs` (devis/factures). Le serveur reste `server.mjs` (routes et orchestration).
- **`n8n-envois-masse.json` est bien livré** (il était cité par le README et présent dans le paquet ; vérifié valide et désormais **embarqué dans l'image Docker** avec `n8n-autobackup.json`).

## 3. Fonctions pour pouvoir vendre

- **Devis & Factures PDF** : sur chaque fiche client, une carte **« Devis & Factures »** — créez un devis ou une facture (éditeur de lignes désignation/quantité/prix, TVA réglable), le **numéro est automatique** (`DEV-2026-0001`, `FAC-2026-0001`), le total est calculé côté serveur. Boutons **« Télécharger PDF »** et **« Envoyer par email »** : le PDF professionnel (logo, coordonnées de l'entreprise, bloc client, lignes, TVA, total TTC, conditions de paiement, numéro et date) est généré sans dépendance (`src/pdf.mjs`, logo JPEG/PNG embarqué, pagination automatique) et envoyé avec la signature habituelle, archivé dans « Envoyés ». Les coordonnées de l'entreprise se règlent dans Paramètres (ou via l'assistant).
- **PWA installable** : manifeste, icônes (y compris maskable), service worker avec **page hors-ligne** — le CRM s'installe sur l'écran d'accueil du téléphone et reste lisible en cas de coupure (API en lecture avec repli cache).
- **Interface multilingue** : les textes principaux (menu, titres de pages, boutons courants) sont extraits vers un dictionnaire — **Français** (défaut), **English**, **العربية** avec **affichage droite-à-gauche** — sélectionnables dans **Paramètres → Langue de l'interface**, mémorisé par appareil et côté serveur.
- **WhatsApp : avertissement clair + API officielle en option** : la carte WhatsApp des Paramètres explique que **WAHA n'est pas l'API officielle** (risque de blocage du numéro) avec les recommandations anti-blocage ; et le CRM est **prêt pour l'API officielle WhatsApp Business Cloud** : variables `WA_CHANNEL=cloud` + `WA_CLOUD_TOKEN` + `WA_CLOUD_PHONE_ID`, activable sans toucher au code (texte ; pièces jointes toujours via WAHA).
- **Assistant de première installation** : au premier démarrage, un écran propose **nom de l'entreprise, logo, nouveau mot de passe admin** (remplace celui des logs) et les **coordonnées pour les devis/factures** ; il rappelle où connecter email et WhatsApp pas à pas. Ne s'affiche qu'une fois (admin), refermable « Plus tard ».
- **Mode licence simple (désactivé par défaut)** : `LICENSE_REQUIRED=1` + `LICENSE_SECRET` + `LICENSE_KEY=CLIENT.EXPIRIE.SIGNATURE` (HMAC-SHA256) — la clé est vérifiée au démarrage, une licence absente/exprimée **empêche le démarrage** avec un message clair ; sans `LICENSE_REQUIRED`, comportement inchangé.

## 4. Variables d'environnement nouvelles ou modifiées

Nouvelles : `SECRET_KEY` (secret de session — sinon généré persistant), `WA_CHANNEL` (`waha`|`cloud`), `WA_CLOUD_TOKEN`, `WA_CLOUD_PHONE_ID`, `WA_CLOUD_API` (optionnel), `LICENSE_REQUIRED`, `LICENSE_KEY`, `LICENSE_SECRET`. Comportement modifié : `ADMIN_PASS`/`API_KEY` — les valeurs « admin » et « change-me » sont refusées (génération automatique à la place). Toutes les autres variables de la v5.23 sont inchangées.

---

# CRM v5.23 — Modifications apportées

Version 5.23.0, construite sur la v5.22. **Toutes les fonctions existantes sont conservées** — le sujet : **éviter d'être bloqué par WhatsApp ou votre fournisseur email lors des envois de masse**, avec des délais intégrés réglables et un **workflow n8n prêt à importer** pour les très gros volumes.

## 1. La réponse à la question

Avant, il y avait une protection minimale : **120 ms** fixes entre deux messages WhatsApp groupés et **aucun délai** entre deux emails groupés — beaucoup trop rapide pour de l'envoi en quantité : c'est exactement le profil qui déclenche le blocage d'un numéro WhatsApp ou le ralentissement d'une boîte SMTP. Désormais :

- **WhatsApp groupé** : une pause de **1,5 seconde** entre chaque message (réglable, variable `WA_BULK_MS`, minimum 100).
- **Email groupé** : une pause de **0,4 seconde** entre chaque email (réglable, variable `MAIL_BULK_MS`, minimum 0).
- **L'écran envoie par tranches de 10** avec une pause entre chaque tranche : chaque requête reste courte (aucun timeout du serveur ou du proxy) et le bouton affiche la **progression en direct** (« Envoi… 20/50 »), avec le résultat détaillé habituel à la fin.
- La boîte d'envoi rappelle la protection ; les deux variables sont documentées dans Paramètres → Variables Coolify.

## 2. Les bons repères anti-blocage (recommandations)

- **WhatsApp (WAHA)** : restez sous ~50 messages/jour sur un numéro récent, 1 message toutes les 10 s en ciblage large (20–30 s si le numéro a moins de 2 semaines), et n'envoyez qu'à des contacts qui vous connaissent. Si un envoi direct au CRM devient trop lent à votre rythme → passez au workflow n8n ci-dessous.
- **Email** : chaque fournisseur impose ses limites (par minute et par jour). 0,4 s entre chaque email (~2,5/s) convient aux boîtes professionnelles ; si votre fournisseur limite à 100–200 messages/heure, réglez `MAIL_BULK_MS` plus haut ou utilisez n8n avec une pause plus longue.

## 3. Le workflow n8n « Envois de masse espacés » (fichier n8n-envois-masse.json)

Le fichier **`n8n-envois-masse.json`** est livré avec le CRM : importez-le dans n8n (Workflows → Import from file), ouvrez le node **« Réglages »** et remplissez :

- **crm_url** : l'adresse de votre CRM (ex. `https://crm.mondomaine.com`) et **crm_key** : votre clé API (Paramètres → Connexion agents).
- **canal** : `whatsapp` ou `email` · **dossier_id** : vide = tous les contacts, sinon l'id du dossier (visible dans l'URL `#contacts/f/12`).
- **message** : vos variables **{prenom}**, **{nom}**, **{email}** sont remplacées pour chaque contact par le CRM, comme dans l'application.
- **delai_secondes** : la pause entre chaque message — c'est vous qui décidez (10 s WhatsApp, 2 s email par défaut).

Comment ça marche : le workflow **charge les contacts** (du dossier choisi), **filtre** ceux qui ont un numéro ou un email valide, puis **envoie un message par contact** via les endpoints du CRM — chaque envoi reste tracé dans la fiche du client, dans « Envoyés » et dans le Journal des erreurs. Entre chaque envoi, un **node Pause** attend le nombre de secondes choisi. À la fin, un **Résumé** compte les envoyés et les échecs. Aucun timeout possible (n8n n'a pas de limite de durée), et l'exécution est journalisée dans n8n.

**Pour programmer l'envoi automatique** (ex. chaque matin à 9 h) : remplacez le premier node « Exécuter » par un trigger **Schedule**. Testez toujours avec 2–3 contacts avant un vrai envoi de masse.

## 4. Rien d'autre n'a changé

- Aucun nouvel endpoint : les délais s'appliquent aux endpoints d'envoi de masse existants (rôles inchangés — WhatsApp ou Email requis, 403 pour les autres comptes, testé).
- Le fichier du workflow est fourni dans le paquet ZIP, à côté de `README-MODIFICATIONS.md`.

---

# CRM v5.22 — Modifications apportées

Version 5.22.0, construite sur la v5.21. **Toutes les fonctions existantes sont conservées** — une seule amélioration : **renommer et supprimer un dossier de contacts devient évident**. Les fonctions existaient déjà, mais leurs boutons étaient pratiquement invisibles.

## 1. Le problème réglé

Les dossiers de contacts pouvaient être renommés et supprimés depuis leur création, mais les boutons n'apparaissaient **qu'au survol de la carte** (transparence 0 → 1) : sur un téléphone ou une tablette — où il n'y a pas de survol — ils étaient invisibles, et même sur PC on ne les remarquait pas. Résultat : « il n'y a pas l'option de renommer un dossier ou de le supprimer ».

## 2. Ce qui change — les options sont visibles partout

- **Sur chaque carte de dossier** (vue dossiers de Contacts) : les trois boutons sont **désormais toujours affichés** en haut à droite — **envoyer** (email ou WhatsApp au groupe), **renommer** (crayon) et **supprimer** (corbeille). Plus besoin de survoler la carte, et ça marche pareil au doigt sur mobile.
- **Dans un dossier ouvert** (cliquez sur un dossier) : la barre du tableau gagne deux boutons **« Renommer »** et **« Supprimer »** juste à côté du bouton « Dossiers ». Le menu **« Menu »** de la même vue propose aussi **« Renommer le dossier « … » »** et **« Supprimer le dossier »**.
- **L'indication « Ouvrir → »** au bas de chaque carte est également permanente (avant : au survol seulement).
- **Supprimer un dossier ne supprime JAMAIS les contacts** : la confirmation le rappelle, et les contacts du dossier repassent simplement « Sans dossier ». Le renommage met le nouveau nom partout : cartes, menus de classement, fiches des contacts, envois groupés.

## 3. Rien d'autre n'a changé

- Aucun changement côté serveur : les endpoints de renommage (`PUT /api/folders/:id`) et de suppression (`DELETE /api/folders/:id`) existaient déjà avec la **visibilité par rôle** — seul un compte ayant accès à la rubrique Contacts peut renommer ou supprimer un dossier ; les autres reçoivent « Accès refusé » (403).

---

# CRM v5.21 — Modifications apportées

Version 5.21.0, construite sur la v5.20. **Toutes les fonctions existantes sont conservées** — trois nouveautés : **les envois groupés** (un email ou un message WhatsApp à tout un dossier de contacts), **les boutons d'envoi directement sur la fiche du client** et **les pièces jointes WhatsApp** (envoyer un fichier dans une conversation).

## 1. Envois groupés depuis les dossiers de contacts

- **Bouton « envoyer » sur chaque dossier** : dans la vue dossiers de Contacts, chaque carte (y compris « Tous les contacts » et « Sans dossier ») porte un bouton d'envoi (flèche) — un clic ouvre la boîte « Envoyer à N contacts » préremplie avec les contacts de ce groupe.
- **Depuis le tableau** : le menu « Menu » de la vue tableau contient « **Envoyer un email au groupe** » et « **Message WhatsApp au groupe** ». Si des contacts sont **cochés**, l'envoi part vers la sélection ; sinon vers tous les contacts affichés.
- **Un message par contact** : chaque contact reçoit **son propre email / son propre message** — vos clients ne voient jamais les autres destinataires. Les variables **`{prenom}`**, **`{nom}`** et **`{email}`** (accolades simples ou doubles) sont remplacées pour chacun (« Bonjour {prenom}, … »).
- **Email** : envoi individuel via votre boîte SMTP, signature jointe automatiquement, chaque envoi archivé dans l'onglet « Envoyés » et tracé sur la fiche du client. **WhatsApp** : envois un par un avec un petit délai entre chaque (protection anti-blocage du compte).
- **Résultat détaillé** : après l'envoi, la boîte affiche chaque contact avec son état — **Envoyé / Échec / Ignoré** (contacts sans adresse email ou sans numéro WhatsApp valide), avec la raison exacte. Les échecs sont aussi notés dans le **Journal des erreurs**.

## 2. Boutons d'envoi sur la fiche du contact

- La fiche (cliquez sur un contact) affiche désormais une **rangée de boutons sous le nom** : **Email** (composeur prérempli avec l'adresse du client), **WhatsApp** (ouvre la conversation avec son numéro) et **Envoyer un fichier**.
- **« Envoyer un fichier »** ouvre une fenêtre dédiée : **les documents du CRM** (onglet Documents) listés avec deux boutons chacun — **Email** (composeur prérempli avec la pièce jointe déjà sélectionnée) et **WhatsApp** (le fichier part immédiatement vers le numéro du client) — plus un bouton **« Choisir un fichier »** pour envoyer un fichier de votre ordinateur (par WhatsApp directement, ou par email après stockage dans Documents).
- Les mêmes actions existent aussi dans le menu **Actions** de la fiche (« Envoyer un email », « Envoyer un fichier »).

## 3. Pièces jointes WhatsApp

- **Trombone dans la barre de saisie** : dans chaque conversation WhatsApp, cliquez sur le trombone pour choisir un fichier (document, photo, PDF…) — une **étiquette du fichier en attente** apparaît au-dessus de la barre, retirable d'un clic. Écrivez une légende si vous voulez, puis envoyez : le fichier part via WAHA (`POST /api/{session}/files`, avec repli automatique sur l'ancienne API `/api/files`).
- **Bulles avec fichier** : chaque envoi de fichier apparaît dans la conversation avec une **étiquette du nom du fichier** et la légende ; l'historique CRM garde le nom du fichier (nouvelle colonne `fname`).
- **Fichiers reçus** : les messages WhatsApp avec média sont enregistrés avec leur nom de fichier quand WAHA le fournit (affiché avec le même étiquette « pièce jointe »).
- Le fichier peut aussi venir des **Documents** (fenêtre « Envoyer un fichier » de la fiche client) — dans ce cas il n'est jamais ré-uploadé : le CRM lit le document déjà stocké.

## 4. Correction au passage

- Dans la vue **« Tous les contacts »**, **l'export CSV** et **« Tout supprimer »** ciblaient zéro contact à cause d'une condition interne — corrigé (les envois au groupe de cette vue bénéficient du même correctif).

## 5. Sécurité

- Les nouveaux endpoints respectent la visibilité par rôle : `/api/waha/file` et `/api/waha/bulk` exigent la rubrique **WhatsApp**, `/api/emails/bulk` la rubrique **Email**. Un compte limité reçoit « Accès refusé » (403) — testé.
- Taille maximale d'un fichier WhatsApp : la même que celle des documents (variable `DOCS_MAX`, 20 Mo par défaut).

---

# CRM v5.20 — Modifications apportées

Version 5.20.0, construite sur la v5.19. **Toutes les fonctions existantes sont conservées** — une seule amélioration : **les messages WhatsApp reçus arrivent désormais quasi en direct**, dans la liste comme dans les notifications, sans avoir à actualiser ni à rouvrir la conversation.

## 1. Le problème réglé

Avant : une conversation n'était synchronisée avec WAHA **que lorsqu'on l'ouvrait**, et l'écran ne rafraîchissait les choses **que toutes les 20 s — et uniquement la conversation ouverte**. Résultat : les nouvelles réponses « n'arrivaient pas directement » — il fallait actualiser la page ou rouvrir la discussion pour les voir, et la liste des conversations (badges, aperçus) restait figée.

## 2. Ce qui change — tout arrive tout seul

- **Synchronisation de fond côté serveur** : toutes les **15 secondes** (réglable via la variable `WA_SYNC`, minimum 10), le CRM récupère automatiquement les derniers messages des **20 conversations les plus actives** directement depuis WAHA. La liste, les badges de non-lus et les notifications 🔔 se mettent à jour tout seuls — **même sans webhook configuré**.
- **Sondage écran accéléré** : la conversation ouverte est rafraîchie **toutes les 8 s** (au lieu de 20 s) et la liste **toutes les 16 s** — un nouveau message s'affiche en quelques secondes.
- **Cache serveur raccourci** : la vérification par conversation passe de 10 s à **6 s** (le statut WAHA reste en cache 15 s, la liste WAHA 30 s — aucun risque de surcharge du conteneur).
- `/api/waha/chats` déclenche aussi une synchronisation en arrière-plan à chaque appel complet.
- **Aperçu toujours frais** : chaque conversation affiche le message le plus récent — celui du CRM s'il est plus récent que le dernier message connu de WAHA, sinon celui de WAHA.

## 3. La lecture reste confortable pendant l'actualisation

- **Position de lecture de la liste conservée** : le rafraîchissement de la liste ne fait plus remonter en haut.
- **Brouillon protégé** : si vous étiez en train d'écrire un message et qu'une réponse arrive pendant ce temps, votre texte en cours de saisie est **conservé** (le curseur reste à la même place).
- **Rafraîchissement discret** conservé : si rien de neuf n'est arrivé, rien ne bouge à l'écran (position de lecture et saisie intactes).

---

# CRM v5.19 — Modifications apportées

Version 5.19.0, construite sur la v5.18. **Toutes les fonctions existantes sont conservées** — une seule réparation : **les messages WhatsApp reçus s'affichent enfin** (avant, on pouvait envoyer, mais les réponses n'apparaissaient jamais si le webhook WAHA n'était pas réglé).

## 1. Le problème réglé

Avant : les réponses WhatsApp ne pouvaient entrer dans le CRM **que par le webhook** de WAHA (variable `WHATSAPP_HOOK_URL`). Si cette variable n'était pas réglée — ou si l'adresse n'était pas joignable depuis le conteneur WAHA — aucun message reçu n'arrivait jamais : vous envoyiez vos messages, mais les réponses de vos clients restaient invisibles.

## 2. Ce qui change — la lecture ne dépend plus du webhook

- **Récupération directe** : à chaque ouverture d'une conversation (et à chaque rafraîchissement automatique des 20 s), le CRM demande maintenant les messages **directement au conteneur WAHA** (`GET /api/{session}/chats/{chatId}/messages`, avec repli automatique sur l'ancienne API `/api/{session}/messages`) et les enregistre dans son historique. Les réponses s'affichent **même sans aucun webhook configuré**.
- **Anti-doublons** : chaque message porte désormais son identifiant WhatsApp (nouvelle colonne `mid`) — un message reçu via le webhook **et** récupéré via l'API n'est enregistré qu'une seule fois, dans les deux sens.
- **Notifications 🔔** : les réponses fraîches (moins de 15 min) récupérées de cette façon créent aussi la notification 🔔 et l'activité sur la fiche du client, comme le faisait le webhook.
- **Messages envoyés depuis votre téléphone** : ils apparaissent aussi dans l'historique du CRM (repérés comme « Moi »).

## 3. Diagnostic de la réception, visible à l'écran

- L'onglet WhatsApp affiche un bandeau **« Réception »** : nombre de messages reçus et date du dernier (« Réception active · 12 messages reçus · dernier il y a 3 min ») ou, si aucune réponse n'est jamais arrivée, l'explication et la marche à suivre.
- Si l'API messages de WAHA ne répond pas (store désactivé), le bandeau le dit : **activez `WAHA_STORE_ENABLED=true`** dans le conteneur WAHA et redéployez-le.
- La carte **6 · WhatsApp** des Paramètres affiche le même compteur de réception.
- **Journal des erreurs** : un appel du webhook WAHA avec une adresse incorrecte (token invalide) est désormais noté comme alerte — vous voyez tout de suite si WAHA tente de vous parler à la mauvaise adresse.

---

# CRM v5.18 — Modifications apportées

Version 5.18.0, construite sur la v5.17. **Toutes les fonctions existantes sont conservées** — une seule nouveauté : l'onglet **WhatsApp s'ouvre et se charge beaucoup plus vite** (fini l'attente de plusieurs secondes pour la connexion et la liste des discussions).

## 1. Le problème réglé

Avant : à chaque ouverture de l'onglet WhatsApp, le CRM interrogeait le conteneur WAHA **en direct et sans cache** — le statut de la session (jusqu'à 8 s d'attente) et la liste des conversations (jusqu'à 9 s d'attente, WAHA interroge WhatsApp Web). Résultat : un écran vide pendant plusieurs secondes, et un sondage toutes les 20 s qui rechargeait tout et faisait sauter la lecture en cours.

## 2. Ce qui change côté serveur (WAHA ne bloque plus)

- **Statut de la session en cache 15 s** (`stale-while-revalidate`) : la première vérification peut prendre jusqu'à 5 s, ensuite la réponse est **instantanée** et WAHA n'est réinterrogé qu'en arrière-plan. Le délai d'attente passe de 8 s à 5 s.
- **Liste des conversations WAHA en cache 30 s** : même mécanisme — premier appel au plus 6 s, ensuite instantané, rafraîchissement en arrière-plan. Les conversations **locales** (historique du CRM, reçu via webhook) sont renvoyées immédiatement dans tous les cas.
- **Nouveau mode rapide `?fast=1`** sur `/api/waha/chats` : répond **uniquement** avec les données locales du CRM, sans jamais attendre WAHA — c'est ce que l'écran demande en premier.

## 3. Ce qui change à l'écran

- **La liste des discussions s'affiche instantanément** dès l'ouverture de l'onglet (historique local), avec un indicateur « Connexion à WhatsApp… » si WAHA n'a pas encore répondu ; les conversations WAHA (libellés, aperçus) arrivent juste après en arrière-plan, **sans clignoter** si rien n'a changé.
- **Statut vérifié toutes les 60 s** au lieu de 20 s — toujours instantané grâce au cache serveur.
- **Rafraîchissement discret de la conversation ouverte** : le sondage des 20 s ne réaffiche plus la discussion si **aucun nouveau message** n'est arrivé — la position de lecture (scroll) est conservée, et une erreur passagère n'efface plus la conversation affichée.

---

# CRM v5.17 — Modifications apportées

Version 5.17.0, construite sur la v5.16. **Toutes les fonctions existantes sont conservées** — deux nouveautés demandées : un **Journal des erreurs système** intégré au CRM (pour voir *pourquoi* une erreur s'est produite, sans ouvrir les logs du conteneur) et des **messages d'erreur précis et persistants** quand un envoi (WhatsApp, email) échoue.

## 1. Onglet « Journal des erreurs » — la cause de chaque erreur, dans le CRM

- Nouvelle rubrique **Journal des erreurs** dans le menu (section Administration, visible par les administrateurs). Elle liste **toutes les erreurs du système** : erreurs du serveur, de WhatsApp (WAHA), des emails (SMTP/POP3), du chatbot, du processus Node et **du navigateur** (erreurs JavaScript côté écran).
- Chaque entrée affiche : **date**, **niveau** (Erreur / Alerte), **source** (Serveur, WhatsApp, Email, Navigateur…), le **message** et un bouton **« Détails »** qui déplie la cause complète (pile d'erreur technique, destinataire concerné, URL, identifiant de la personne qui a déclenché l'action).
- **Filtres** en haut : Tout / Erreurs / Alertes, plus une **recherche** (message, source, utilisateur, page). Compteurs d'entrées affichés en tête. Boutons **Actualiser** et **Vider** (avec confirmation).
- Le journal garde les **~700 dernières entrées** (les plus anciennes sont supprimées automatiquement) et survit aux redémarrages : il est stocké en base comme le reste.

## 2. Ce qui est journalisé automatiquement

- **Erreurs inattendues du serveur** (500) : la requête, la pile d'erreur complète et l'utilisateur concerné.
- **WhatsApp** : message refusé par WAHA (avec le motif exact renvoyé par WAHA), WAHA injoignable (avec le code réseau), `WAHA_URL` manquante.
- **Emails** : envoi impossible (motif SMTP), test SMTP en échec, vérification de la boîte en échec (tâche de fond).
- **Chatbot / Assistant IA** : webhook n8n qui répond une erreur, LibreChat injoignable.
- **Sécurité** : chaque **échec de connexion** (identifiant/mot de passe incorrect) est noté comme alerte.
- **Navigateur** : toute erreur JavaScript non interceptée et **chaque appel API en échec** (4xx/5xx) est envoyé au journal avec la page où c'est arrivé — c'est souvent là que se cache la raison d'un « Erreur » affiché à l'écran.
- **Processus** : les erreurs fatales Node (uncaughtException / unhandledRejection) sont journalisées au lieu d'interrompre brutalement le service.

## 3. Envois qui échouent : le vrai message d'erreur reste à l'écran

- **WhatsApp** : quand un message ne part pas, le toast n'est plus le seul indice — un **bandeau rouge persistant** s'affiche au-dessus de la barre de saisie avec la **raison exacte** (session WhatsApp non scannée, WAHA injoignable, numéro invalide…). Il reste affiché sur la conversation (même après l'actualisation automatique des 20 s) jusqu'à ce qu'un envoi réussisse. La bulle « Échec » rouge reste dans l'historique.
- **Email** : si l'envoi échoue depuis le composeur, l'erreur exacte s'affiche **dans le composeur** (bandeau au-dessus des boutons) au lieu de disparaître avec le toast — vous pouvez corriger et renvoyer sans recommencer le message.

## 4. Rôles et permissions

- Le journal est réservé aux **administrateurs** : menu caché pour les autres comptes, et l'API (`/api/logs`) renvoie 403 aux non-admins. La remontée des erreurs navigateur (`/api/log-client`) est ouverte à tout utilisateur connecté (aucune donnée sensible, aucun droit obtenu).

## 5. Pour l'intégration (n8n / agents)

- L'API suit : `GET /api/logs` (filtres `level=error|warn`, `q`, `limit`) et `DELETE /api/logs` (purge), plus `POST /api/log-client`. La spécification **/openapi.json** est à jour — un agent n8n peut donc relire le journal.

---

# Historique — CRM v5.16 (version précédente)
Version 5.16.0, construite sur la v5.15. **Toutes les fonctions existantes sont conservées** — trois grandes nouveautés demandées : un espace **Documents**, les **pièces jointes dans les emails**, et la **messagerie WhatsApp** branchée sur votre conteneur **WAHA**.

## 1. Onglet « Documents » — vos fichiers stockés dans le CRM

- Nouvelle rubrique **Documents** dans le menu (section Outils). Vous y déposez vos fichiers : **cliquez dans la zone** ou **glissez-déposez** un ou plusieurs fichiers à la fois (jusqu'à 20 fichiers, 25 Mo au total par envoi — réglable avec la variable `DOCS_MAX_MB`).
- Chaque document affiche un **badge de type** (PDF rouge, image bleue, archive, tableur…), sa **taille**, la **date** et la **personne qui l'a ajouté**. Une **recherche** filtre par nom, et trois compteurs en haut : nombre de documents, espace utilisé, ajoutés ces 30 derniers jours.
- Sur chaque document : **Télécharger** (le fichier d'origine, intactly), **Renommer**, **Supprimer**. Les fichiers sont stockés **sur le disque du serveur** (dossier `documents` du volume de données) et leurs informations dans la base — ils sont **conservés même après redémarrage** et inclus dans l'**export** et la **sauvegarde automatique** de la base.

## 2. Email avec pièces jointes

- Dans le **composeur email** (onglet Email → Nouvel email), une zone **« Pièces jointes »** est apparue : le bouton **« Ajouter des fichiers »** ouvre le même sélecteur que Documents — chaque fichier choisi devient une **puce** (nom + taille) que l'on peut **retirer** avant l'envoi.
- Les fichiers joints sont **automatiquement stockés dans l'onglet Documents** — ils restent donc disponibles pour un prochain email. Maximum **20 Mo au total** par email (au-delà, un message clair invite à compresser).
- Le message part en **multipart/mixed** (pièces jointes encodées en base64, noms conservés, accents inclus) — compatible avec Gmail, Outlook, etc. L'email archivé dans **« Envoyés »** mentionne les pièces jointes dans son aperçu (« — 1 pièce jointe : conditions-formation.pdf »).

## 3. Onglet « WhatsApp » — votre conteneur WAHA

- Nouvelle rubrique **WhatsApp** dans le menu. Elle se connecte à **votre conteneur WAHA** existant (WhatsApp HTTP API) : il suffit d'ajouter la variable d'environnement **`WAHA_URL`** (ex. `http://waha:3000` si les deux conteneurs sont sur le même réseau Coolify) puis de redéployer — aucune autre configuration.
- **Barre de statut** en haut : session connectée (vert), en attente de scan du QR, WAHA injoignable ou non configuré — avec le lien **« Webhook réception »** à copier.
- **Liste des conversations** : les discussions connues de WAHA + tous les numéros ayant déjà échangé avec le CRM, avec **aperçu du dernier message**, **badge du nombre de messages** et **nom du contact CRM** reconnu automatiquement par numéro de téléphone. Le bouton **« Nouvelle conversation »** propose vos contacts avec un numéro.
- **Envoi** : tapez votre message dans le composeur en bas (Entrée = envoyer, Maj+Entrée = nouvelle ligne) — le message part via WAHA (`/api/sendText`), la bulle verte s'affiche à droite et la conversation est **enregistrée dans le CRM**. Numéros acceptés sous toutes les formes : `+213 555 12 34 56` → `213555123456@c.us`.
- **Réception** : copiez le lien **« Webhook réception »** dans la variable `WHATSAPP_HOOK_URL` de WAHA (événements : `message`) — chaque message reçu apparaît **automatiquement** dans la conversation (rafraîchi toutes les 20 s), crée une **alerte** dans le CRM et une **activité** sur la fiche du contact correspondant. Le lien contient un **token secret** (le régénérer depuis Paramètres si besoin).
- La conversation reste liée à la **fiche contact** (bouton « Fiche ») ; les envois et réceptions y sont **historisés** dans les activités.

## 4. Paramètres — nouvelle carte « 6 · WhatsApp (WAHA) »

- Dans **Paramètres → Toutes les connexions du CRM**, une sixième puce **« 6 · WhatsApp (WAHA) »** affiche : l'état de la session (connectée / QR à scanner / injoignable), l'URL WAHA, le nom de la session (`WAHA_SESSION`, défaut `default`), les **variables à ajouter dans Coolify** (`WAHA_URL`, `WAHA_API_KEY` si votre WAHA est protégé par une clé, `WAHA_SESSION`, `DOCS_MAX_MB`) et **l'adresse du webhook de réception** avec le bouton copier.

## 5. Rôles et permissions

- Les deux nouvelles rubriques suivent le **même système de rôles** que le reste : un compte créé **avant** v5.16 n'a **pas** Documents ni WhatsApp par défaut (menu caché + API protégée en 403) — l'administrateur les active en un clic depuis la page **Utilisateurs** (cases Documents / WhatsApp), comme pour les autres rubriques.

## 6. Corrections de navigation (profit à toutes les pages)

- **Correction d'un blocage de page** : quand deux navigations partaient en même temps (ex. clic sur un lien pendant le chargement), la page pouvait rester **bloquée sur le squelette de chargement** et se re-rendre en boucle. Le routage ne relance plus une navigation identique déjà en cours — la page s'affiche toujours, même après un double-clic rapide.
- **Retour en haut à chaque changement de page** : depuis la v5.15, seul le contenu défile — mais si vous étiez descendu dans une page longue puis changiez de rubrique, la nouvelle page pouvait s'ouvrir « dans le vide ». Désormais **chaque nouvelle page s'affiche depuis son début** (le menu, lui, reste statique — v5.15 inchangé).
- Bouton **« Webhook réception »** et boutons **« Retour » / « Fiche »** de WhatsApp réparés (ils étaient écrasés à 30 px par le style des boutons-icônes).

## 7. Vérifications effectuées

- **50/50 tests navigateur PASS** (desktop 1440×900, serveur réel + **WAHA simulé** + **serveur SMTP simulé**) : upload multi-fichiers (glisser-déposer et clic), liste/recherche, téléchargement avec contenu identique octet par octet, renommage, suppression ; composeur email avec pièce jointe → message **multipart/mixed** vérifié sur le fil du serveur SMTP (nom de fichier, base64 décodable, contenu intact), archivage « Envoyés » avec mention de la pièce ; WhatsApp : statut session, liste des 2 conversations du conteneur, envoi (chatId normalisé `@c.us`, texte exact reçu par WAHA), **webhook entrant** (message reçu stocké, alerte + activité créées sur le contact reconnu par numéro, token invalide refusé) ; Paramètres : carte WhatsApp complète ; régressions v5.12→v5.15 (bulle IA glow, menu statique) OK ; **0 erreur JavaScript** sur toute la session.
- **9/9 tests rôles PASS** : compte sans droits → menu Documents/WhatsApp cachés + API en 403 ; après autorisation par l'admin → rubriques visibles et API en 200.
- **Mobile 390×844** vérifié : pages Documents et WhatsApp sans débordement horizontal, liste → conversation (liste cachée, bouton Retour visible, composeur en bas), retour en haut après changement de page.
- Syntaxe revalidée (`node --check` sur `server.mjs`, les 5 blocs de `index.html`).

## 8. Variables d'environnement (Coolify)

| Variable | Obligatoire ? | Rôle |
| --- | --- | --- |
| `WAHA_URL` | Non (WhatsApp désactivé sans elle) | Adresse de votre conteneur WAHA, ex. `http://waha:3000` |
| `WAHA_API_KEY` | Non | Clé `x-api-key` si votre WAHA est protégé |
| `WAHA_SESSION` | Non (défaut `default`) | Nom de la session WhatsApp dans WAHA |
| `DOCS_MAX_MB` | Non (défaut `25`) | Taille maximum acceptée par téléversement de documents |

Dans **WAHA** : `WHATSAPP_HOOK_URL` = le lien « Webhook réception » copié depuis l'onglet WhatsApp (ou Paramètres → 6 · WhatsApp) et `WHATSAPP_HOOK_EVENTS=message`.

| Fichier | Changements |
| --- | --- |
| `index.html` | Onglet Documents (CSS + vue + actions), onglet WhatsApp (CSS + vue + statut/liste/conversation/envoi), composeur email + pièces jointes, carte Paramètres WhatsApp, icônes `wa`/`clip`, routage anti-boucle + retour en haut |
| `server.mjs` | Tables `docs` + `wa_msgs`, upload multipart `/api/docs` (+ download/rename/delete), routes `/api/waha/*` (status/chats/history/send), webhook public `/api/hooks/waha/<token>`, SMTP multipart/mixed avec pièces jointes, config/export/openapi/logs étendus |
| `package.json` / `package-lock.json` | version 5.16.0 |
| `Dockerfile`, `n8n-autobackup.json`, données existantes | **inchangés** |

---

## Conservé de la v5.15 (rappel)

Version 5.15.0, construite sur la v5.14. **Toutes les fonctions existantes sont conservées** — une seule correction de mise en page, suite à votre retour : la barre de menu qui disparaissait quand on faisait défiler une longue page.

## 1. Barre de menu statique (le menu ne défile plus)

- **Avant** : sur une page longue (ex. Paramètres), faire défiler la page faisait **monter le menu et sortir de l'écran** — il « partait avec la page ».
- **Maintenant** : la barre de menu est **statique**. Elle reste **toujours visible, entièrement, pendant tout le défilement** — sur toutes les pages (Paramètres, Clients, Dossiers, Tableau de bord, etc.), pas seulement Paramètres.
- **Ce qui défile** : uniquement le **contenu** de la page (la zone à droite du menu). Le menu, lui, ne bouge plus d'un pixel.
- Fonctionne aussi quand le menu est **réduit** (icônes seules) et sur **mobile/tablette** (menu ouvrant par le bouton ☰, déjà fixe — inchangé).

## 2. Détails techniques

- Le défilement de la page entière a été supprimé : le document est figé à la hauteur de l'écran, et **seul `<main>` (la colonne de contenu) défile** (`overflow-y: auto`).
- La ligne de grille du corps est fixée à la hauteur de l'écran (`grid-template-rows: minmax(0, 1fr)`), l'aside prend `height: 100%` — le menu ne peut donc plus « s'en aller » quelle que soit la longueur de la page.
- Les en-têtes de page collants (`.top`) et les en-têtes de tableaux (`thead` collant) continuent de fonctionner, désormais à l'intérieur de la zone qui défile.

## 3. Vérifications effectuées

- Test navigateur (desktop 1440×900) : connexion, page Paramètres, défilement jusqu'en bas — **le menu reste entièrement visible** (aucun pixel ne sort de l'écran), la page défile bien jusqu'au pied de page.
- Navigation au clavier/souris depuis le menu : les pages s'ouvrent toujours ; en-tête de page collant OK ; bulle IA déplaçable et panneau OK (régressions v5.12→v5.14 non détectées).
- Test mobile/tablette (900×700) : bouton ☰ ouvre le menu en tiroir fixe, le contenu défile dans sa zone.
- Syntaxe revalidée (`node --check` sur `server.mjs`, les 5 blocs de `index.html`) ; `server.mjs` inchangé.

| Fichier | Changements |
| --- | --- |
| `index.html` | 4 règles CSS de mise en page (`html/body`, `body` grille, `main#m`, `aside`) |
| `package.json` / `package-lock.json` | version 5.15.0 |
| `server.mjs`, données, fonctions, rôles, bulle IA | **inchangés** |

---

## Conservé de la v5.14 (rappel)

Version 5.14.0, construite sur la v5.13. **Toutes les fonctions existantes sont conservées** — deux retouches sur la bulle du chatbot, suite à vos retours.

## 1. Nouvel avatar de la bulle (image fournie)

- Le **cercle du chatbot** porte désormais la **nouvelle image** : la boule verte pleine fourrure avec ses petits bras et ses pieds (PNG fourni, recadré proprement sur le personnage avec une marge pour ne rien couper).
- Le même avatar s'affiche **à l'écran d'accueil du chat**. Toujours **intégré dans l'application** (aucun fichier à déployer, aucun appel réseau).

## 2. GLOW entièrement vert

- Le halo lumineux de la bulle était vert + violet : il est désormais **100 % vert** — deux couches de lueur verte qui **respirent doucement** (pulsation 3,2 s), plus intense au pic.
- Le **flottement au survol** et le **glisser-déposer** restent inchangés (glow coupé pendant le déplacement pour rester précis).

## 3. Vérifications effectuées

- Test navigateur : connexion, bulle avec **nouvel avatar** (image intégrée), **animation glow verte active**, déplacement + mémorisation de la position, ouverture du panneau (en-tête « Agent Kroma », chat épuré conservé), envoi d'un message (erreur webhook propre), page `#ai` intacte — **0 erreur JavaScript**.
- Syntaxe revalidée (`node --check` sur `server.mjs`, les 5 blocs de `index.html`) ; `server.mjs` inchangé.

| Fichier | Changements |
| --- | --- |
| `index.html` | `AI_DOT` (nouvelle image), `.fxbtn` + `@keyframes fxglow` (glow vert) |
| `package.json` / `package-lock.json` | version 5.14.0 |
| `server.mjs`, données, fonctions, rôles | **inchangés** |

---

## Conservé de la v5.13 (rappel)

Version 5.13.0, construite sur la v5.12. **Toutes les fonctions existantes sont conservées** — cette version suit vos retours : le **chat est épuré** des textes inutiles, le **composeur n'a plus de rectangle interne**, la **bulle est en GLOW** (halo lumineux pulsant) et **se met à flotter quand la souris la survole**, et la bulle porte le **nouvel avatar dot** (la boule verte fournie).

## 1. Chat épuré — textes retirés

- **Pied du composeur supprimé** : « Entrée : envoyer · Maj+Entrée : nouvelle ligne » et « Agent Kroma peut faire des erreurs » n'apparaissent plus — le composeur s'arrête proprement sous le champ.
- **En-tête allégé** : le statut affiche seulement « En ligne » (le « · répond en quelques secondes » est retiré).
- **Écran d'accueil réduit à l'essentiel** : l'avatar et « Bonjour, je suis Agent Kroma ! » restent ; le paragraphe descriptif et les **3 suggestions cliquables sont retirés** (même épurage sur la page « Assistant IA »).

## 2. Composeur : plus de rectangle interne

- Le **halo de focus du champ** (un petit rectangle arrondi violet clair qui s'affichait à l'intérieur de la pilule quand on écrivait) est supprimé — dans la bulle **et** sur la page « Assistant IA ». La pilule garde son contour accent quand le champ est actif.

## 3. Bulle en GLOW + flottement au survol

- **Glow permanent** : la bulle porte un **halo lumineux doux** (vert + accent) qui **respire lentement** (pulsation 3,2 s) — elle est visible de loin et vivante, sans crier.
- **Flottement au survol** : dès que la souris passe sur la bulle, elle **se met à flotter** (montée-descente douce) tant que le curseur reste dessus — le halo s'intensifie en même temps.
- Le **glisser-déposer reste prioritaire** : pendant le déplacement, glow et flottement se coupent pour rester précis ; position toujours mémorisée.

## 4. Nouvel avatar dot (boule verte)

- L'image fournie remplace la précédente **sur la bulle** (bouton flottant) et **à l'écran d'accueil du chat**. Toujours **intégrée dans l'application** (aucun fichier à déployer).

## 5. Vérifications effectuées

- Test navigateur complet : connexion, bulle avec **animation glow** active (animationName vérifié), flottement au survol, **déplacement + mémorisation**, ouverture du panneau, en-tête « En ligne » seul, **accueil sans suggestions ni paragraphe**, **composeur sans halo interne** (box-shadow calculée = none même champ actif), envoi d'un message (erreur webhook propre), page `#ai` épurée — **0 erreur JavaScript**.
- Syntaxe revalidée (`node --check` sur `server.mjs`, les 5 blocs de `index.html`) ; `server.mjs` inchangé.

| Fichier | Changements |
| --- | --- |
| `index.html` | CSS `.fxbtn` (glow + flottement), `.fxbar textarea` / `.aib textarea` (halo retiré), CSS `.fxfoot` / `.fxhints` / `.fxwelcome p` supprimés ; rendu `FX.render` / `FX.welcome` / `V.empty` épurés ; nouvel avatar dot |
| `package.json` / `package-lock.json` | version 5.13.0 |
| `server.mjs`, données, fonctions, rôles | **inchangés** |

---

## Conservé de la v5.12 (rappel)

Version 5.12.0, construite sur la v5.11. **Toutes les fonctions existantes sont conservées** — cette version suit vos retours sur la bulle IA : **elle se déplace où vous voulez**, le **design du chat change** (plus aéré et plus clair), l'assistant n'affiche **plus qu'un seul agent — Agent Kroma** — et le **logo Kroma officiel** remplace le « K », tandis que la **bulle porte l'avatar dot** fourni.

## 1. Bulle déplaçable partout (souris + tactile)

- **Glisser-déposer** : attrapez la bulle (le curseur devient une main) et posez-la **n'importe où sur l'écran** — bords doux de 8 px pour ne jamais la perdre hors-champ ; **au doigt** sur téléphone (zone tactile optimisée, plus de sélection accidentelle).
- **Position mémorisée** : l'endroit choisi est **enregistré sur l'appareil** — la bulle revient exactement là où vous l'avez laissée, y compris après rechargement, et se replace automatiquement si la fenêtre est redimensionnée.
- **Clic = ouverture** : un simple clic (sans glisser) ouvre le chat ; le **panneau s'ouvre toujours juste au-dessus de la bulle**, où qu'elle soit, et se recale proprement contre les bords.

## 2. Design du chat entièrement refait

- **Messages plus aérés** : fini les cartes encadrées — les réponses d'Agent Kroma s'affichent **directement sur le fond**, avec son **avatar logo** à gauche ; vos messages restent en **bulle accent à droite** ; bouton **Copier** discret au survol.
- **En-tête clair** : **logo Kroma rond** avec double anneau, nom **Agent Kroma**, statut « En ligne · répond en quelques secondes » avec point pulsant, boutons nouvelle conversation et fermer.
- **Écran d'accueil** : l'**avatar dot** en grand, « Bonjour, je suis Agent Kroma ! » et les **3 suggestions cliquables**.
- **Composeur affiné** : champ pill auto-extensible, halo accent au focus, bouton d'envoi circulaire qui tourne pendant l'envoi.

## 3. Un seul agent : Agent Kroma, avec son vrai logo

- **Rangée de sélection supprimée** : la bulle et la page « Assistant IA » n'affichent **plus la liste des agents ni le menu déroulant** — un seul agent **Agent Kroma** est utilisé (l'identifiant technique configuré reste celui d'origine, les conversations enregistrées suivent toujours le même agent).
- **Logo Kroma officiel** : l'image fournie (logo noir sur fond vert fluo) remplace **toutes les avatars-lettres « K »** — en-tête du chat, avatar à côté de chaque réponse, en-tête de la page Assistant IA, écran d'accueil de la page. Images **intégrées directement dans l'application** (aucun fichier à déployer, aucun appel réseau).
- **Badge et statut** conservés : point vert « en ligne » sur la bulle, badge de messages non lus.

## 4. Vérifications effectuées

- Test navigateur complet : connexion, présence de la bulle avec l'avatar dot, **déplacement de la bulle** (position changée + mémorisée), ouverture du panneau au-dessus de la bulle, écran d'accueil avec avatar, **envoi d'un message** (erreur d'affichée proprement en local, webhook absent), page `#ai` avec en-tête Agent Kroma et logo — **0 erreur JavaScript**.
- Syntaxe revalidée (`node --check` sur `server.mjs`, les 5 blocs de `index.html`) ; design clair et sombre respectés ; comportement téléphone adapté.

| Fichier | Changements |
| --- | --- |
| `index.html` | CSS `.fx*` refondu + `.aiagent`, module `FX` (déplacement `drag`/`place`/`clamp`, position mémorisée, rendu agent unique), page `#ai` (en-tête agent unique, accueil avec logo) |
| `package.json` / `package-lock.json` | version 5.12.0 |
| `server.mjs`, données, fonctions, rôles | **inchangés** |

---

## Conservé de la v5.11 (rappel)

Version 5.11.0, construite sur la v5.10. **Toutes les fonctions existantes sont conservées** — cette version transforme l'**Assistant IA** en une **bulle de discussion flottante en bas à droite** (style ChatGPT) : un avatar permanent accessible depuis **toutes les pages**, qui affiche les **agents IA** et permet de **changer d'agent en un clic**, dans un panneau de chat professionnel.

## 1. L'Assistant IA devient une bulle de chat flottante (bas droite)

- **Bulle permanente façon ChatGPT** : un disque sombre de 54 px avec l'icône étoile, un **point vert « en ligne »** et une **animation de survol** — présente en permanence en bas à droite de l'application, sur toutes les rubriques, sans quitter la page en cours.
- **Badge « messages non lus »** : quand une réponse de l'assistant arrive pendant que la bulle est fermée, un compteur violet apparaît sur la bulle — il s'efface dès l'ouverture.
- **Panneau de chat professionnel** (400 px, coins arrondis, ombre douce, ouverture animée depuis la bulle) :
  - **En-tête** : **avatar dégradé unique par agent** (couleur déterminée par l'identifiant de l'agent), nom de l'agent, **statut « En ligne »** avec point pulsant, boutons nouvelle conversation et fermer (Échap fonctionne aussi).
  - **Sélecteur d'agents IA** : une rangée de **jetons-avatar cliquables** (un par agent configuré) — l'agent actif porte l'anneau accent ; **changer d'agent se fait en un clic** et chaque agent garde ses propres conversations.
  - **Messages façon ChatGPT** : l'assistant répond **à gauche** avec son **avatar-rond** et une bulle-carte (rendu Markdown : gras, titres, listes, code, blocs de code), l'utilisateur écrit **à droite** dans une **bulle accent** ; **indicateur de frappe** (points animés) avec **chronomètre** pendant la génération, curseur de streaming pendant l'affichage, bouton **Copier** au survol.
  - **Écran d'accueil** : avatar étoile, « Comment puis-je vous aider ? » et **suggestions cliquables** qui remplissent le champ.
  - **Composeur** : champ arrondi auto-extensible (Maj+Entrée pour la nouvelle ligne), **bouton d'envoi circulaire accent** qui tourne pendant l'envoi, rappel « Peut faire des erreurs ».
- **Synchronisation totale avec la page « Assistant IA »** : la bulle et la page partagent **le même état** (agent courant, conversations, sessions, historiques enregistrés dans le CRM) — une réponse envoyée depuis l'une met à jour l'autre ; la page garde sa **liste complète des conversations** et sa documentation.
- **Design Attio × Twenty respecté** : variables de couleurs existantes, **mode sombre adapté automatiquement**, **téléphone** : panneau adapté (largeur totale, respect de la zone sûre), bulle accessible au pouce.
- **Aucune régression** : l'assistant non configuré n'affiche **pas** de bulle (la page explique la configuration) ; la page « Assistant IA » et ses droits par rôle sont inchangés ; le serveur n'a pas changé.

## 2. Vérifications effectuées

- Test navigateur complet avec **2 agents** (« Commercial », « Support ») et **webhook simulé** : ouverture de la bulle depuis Accueil, envoi d'un message, **réponse affichée façon ChatGPT**, **changement d'agent en un clic** (historiques séparés), badge non-lus après réponse bulle fermée, fermeture par Échap, ouverture de la page #ai intacte — **0 erreur JavaScript**.
- Visuel vérifié en **clair et sombre**, sur **1440 × 900** (ordinateur) et **390 × 844** (téléphone).
- Syntaxe revalidée (`node --check` sur `server.mjs` et les 5 blocs de `index.html`) ; `server.mjs` inchangé.

| Fichier | Changements |
| --- | --- |
| `index.html` | CSS de la bulle + du panneau (`.fx*`), module `FX` (état partagé, rendu, envoi avec streaming, badges), synchronisation bulle ↔ page (`_fxSync` / `_fxPage`, `setAgent`) |
| `package.json` / `package-lock.json` | version 5.11.0 |
| `server.mjs`, design des pages, fonctions, données, rôles | **inchangés** |

## Conservé de la v5.10 (rappel) — fin de la boucle « l'application ne s'ouvre pas »

Version 5.10.0, construite sur la v5.9. **Aucune fonction, page ou design changé** — cette version corrige définitivement le bug **« l'application ne s'ouvre pas correctement »** observé dans la console du navigateur sous la forme `GET /api/auth/me 401 (Unauthorized)` : la session était morte côté base de données (compte supprimé ou désactivé, base réinitialisée lors d'un redéploiement) mais le cookie restait « valable » en apparence — l'application se rechargeait **en boucle infinie** sans jamais s'afficher, ni proposer la connexion.

## 1. Fin de la boucle « l'application ne s'ouvre pas » (401 auth/me en boucle)

- **Cause identifiée** : deux contrôles différents étaient appliqués. La **page racine** validait seulement la *signature et la date d'expiration* du cookie ; l'API **`/api/auth/me`** validait *en plus* que le compte existe toujours et est actif **en base de données**. Avec un cookie pointant vers un compte disparu : la racine servait l'application → l'application appelait `auth/me` → 401 → l'application se redirigeait vers `/` → la racine resservait l'application → nouveau 401 → **boucle sans fin**, l'écran ne s'ouvrait jamais.
- **Correctif serveur (page racine)** : la racine `/` et `/index.html` appliquent désormais **le même contrôle complet que l'API** (compte existant + actif). Si le cookie est mort, il est **effacé automatiquement** et la **page de connexion s'affiche directement** — un simple rechargement suffit à retrouver l'écran « Se connecter ».
- **Correctif serveur (API)** : tout 401 causé par un compte disparu renvoie l'**effacement du cookie** dans la réponse — le navigateur arrête d'envoyer une session morte.
- **Correctif navigateur (anti-boucle)** : sur un 401, l'application efface d'abord la session (appel `logout`, toujours accessible) **puis** rejoint la page de connexion — même en cas de décalage, aucun scénario ne peut recharger l'application indéfiniment.
- **Sécurité** : si la base est momentanément injoignable, la racine garde l'ancien contrôle (aucune régression pendant une coupure PostgreSQL) ; les comptes actifs, l'admin et l'accès par clé API (n8n, agents) ne changent pas de comportement.

## 2. Vérifications effectuées

- **Cas du bug (reproduit puis corrigé)** : connexion d'un utilisateur → suppression de son compte par l'admin → rechargement : avant, boucle infinie ; après, **page de connexion affichée immédiatement** (cookie effacé, console propre).
- **Cookie falsifié valable** (signature correcte, compte inexistant en base) : page de connexion affichée, pas de boucle.
- **Parcours nominal revalidé** : connexion admin → 12 rubriques parcourues, `auth/me` 200, 0 erreur JavaScript ; déconnexion → page de connexion ; reconnexion → application.
- Syntaxe revalidée (`node --check` sur `server.mjs` et les 5 blocs de `index.html`).

| Fichier | Changements |
| --- | --- |
| `server.mjs` | racine `/` contrôlée comme l'API (`authOf`) + effacement du cookie mort ; 401 « compte disparu » efface la session |
| `index.html` | `_apiNet` : sur 401, logout puis redirection (anti-boucle) |
| `package.json` / `package-lock.json` | version 5.10.0 |
| design, fonctions, pages, données, Dockerfile | **inchangés** |

## Conservé de la v5.9 (rappel) — anti-blocage réseau

Version 5.9.0, construite sur la v5.8. **Aucune fonction, page ou design changé** — cette version corrige le bug **« l'application ne charge pas / je n'arrive pas à l'ouvrir »** : l'écran restait bloqué sur le squelette de chargement quand un appel au serveur ne répondait plus (vérification email POP3 longue, base occupée, redéploiement en cours, proxy…).

## 1. Anti-blocage réseau : plus aucun écran figé à l'infini

- **Diagnostic** : tous les écrans attendent une réponse du serveur ; si UN appel restait suspendu (serveur occupé, connexion interrompue), la page restait sur « chargement » **sans fin** — aucune rubrique ne s'ouvrait, sans message.
- **Limite de temps sur chaque appel API** : lecture **20 s**, écriture **90 s** (imports CSV et vérification email, qui peuvent durer). Passé ce délai, l'attente est coupée proprement (AbortController).
- **Message clair à la place du blocage** : la page affiche « Le serveur ne répond pas (délai dépassé) — réessayez dans un instant » et **l'application reste utilisable** — cliquer ailleurs recharge la rubrique normalement (testé en simulant un serveur suspendu : message affiché après 20 s, navigation de récupération immédiate, aucune erreur JS).
- **Session expirée (401)** : l'appel « fantôme » éventuel est retiré du cache avant la redirection vers la page de connexion — aucun appel figé ne peut survivre à une reconnexion.
- **Reprise après coupure** : en cas d'échec réseau, l'entrée concernée du cache v5.7 est supprimée — la tentative suivante repart sur des données fraîches.

## 2. Vérifications effectuées

- Déploiement neuf du ZIP (données réalistes : 45 contacts, 3 dossiers, 2 colonnes personnalisées) : **12 rubriques parcourues, 0 erreur JavaScript, 0 écran figé**.
- Test de charge réseau simulé : endpoint suspendu → message après 20 s → navigation de récupération OK.
- Syntaxe revalidée (`node --check` sur les 5 blocs) ; `server.mjs` inchangé.

| Fichier | Changements |
| --- | --- |
| `index.html` | `_apiNet` : AbortController (20 s GET / 90 s POST) + message d'erreur clair ; nettoyage du cache sur 401 |
| `package.json` / `package-lock.json` | version 5.9.0 |
| `server.mjs`, design, fonctions, données | **inchangés** |

## Conservé de la v5.8 (rappel) — Contacts compact Attio × Twenty

Version 5.8.0, construite sur la v5.7. **Aucune donnée, colonne, action ou fonction changée** — cette version refait **uniquement la présentation visuelle de la page Contacts** pour ressembler aux vues de données compactes d'**Attio × Twenty CRM** : priorité à la visibilité globale, à la densité d'information et à la lisibilité.

## 1. Vue « Contacts » compacte façon Attio × Twenty (présentation seule)

- **Tableau dense** : hauteur de ligne ramenée à **43 px** (au lieu de ~75 px), typo réduite (12,5 px), séparateurs fins, espacements horizontaux/verticaux minimisés — **15 lignes visibles sur un écran 1440 × 900** et **11 sur un téléphone 390 × 844**, sans carte surdimensionnée ni espace perdu.
- **Avatars d'initiales 26 px** devant chaque nom (générés du nom côté affichage — **aucune donnée modifiée**), nom, dossier et source sur **une seule ligne** (plus de retour à la ligne dans la cellule Nom).
- **En-têtes de colonnes collants (sticky)** : le tableau défile sous ses titres dans sa propre zone de défilement — les titres restent visibles même avec des centaines de contacts ; barre d'actions groupées et recherche restent en place au-dessus.
- **Boutons de fin de ligne (modifier / supprimer) révélés au survol** façon Attio — écran plus propre ; sur tactile (pas de survol) ils restent **toujours visibles**.
- **Formats réduits** : badges dossier/source 10 px, sélecteur Statut compact, cases à cocher 13 px, recherche compacte, barre de sélection groupée resserrée sur une hauteur minimale.
- **Cartes de dossiers resserrées** (vue « Dossiers » accessible via le bouton existant — navigation inchangée) : icônes 28 px, plus de densité, aucun changement de fonction.
- **Mode sombre adapté automatiquement** (variables existantes) — vérifié par capture d'écran.

## 2. Vérifications effectuées

- Hauteur de ligne mesurée : **43 px** ; en-tête sticky validé au défilement (les titres restent à leur place) ; avatar 26 px ; défilement horizontal conservé quand il y a beaucoup de colonnes.
- Testé sur ordinateur (1440 × 900) **et** mobile (390 × 844), clair **et** sombre, avec 32 contacts de test.
- Syntaxe JS revalidée (5 blocs `node --check` OK) ; `server.mjs`, les rôles et toutes les fonctions **inchangés**.

| Fichier | Changements |
| --- | --- |
| `index.html` | CSS scopé `.ctbl` (tableau compact, en-têtes sticky, avatar `.cav`, survols), selbar/recherche compactes, cartes de dossiers resserrées ; cellule Nom sur une ligne + initiales (visuel) |
| `package.json` / `package-lock.json` | version 5.8.0 |
| `server.mjs`, données, champs, actions, navigation | **inchangés** |

## Conservé de la v5.7 (rappel) — navigation quasi instantanée

Version 5.7.0, construite sur la v5.6. **Toutes les fonctions, textes, pages et le design existants sont conservés** — cette version corrige uniquement la **lenteur au changement de page** (Accueil → Contacts → …), constatée sur ordinateur **et** sur téléphone.

## 1. Navigation quasi instantanée entre les pages (correctif « ça prend du temps à charger »)

- **Cause identifiée** : chaque changement de rubrique relançait **tous** les aller-retours réseau (statistiques, listes, audit, trackers, badges…) avant d'afficher la page. Sur téléphone (réseau + processeur plus lents), l'attente était encore plus visible.
- **Cache GET courte durée (20 s)** : les réponses des endpoints en lecture sont gardées en mémoire — revenir sur une page déjà visitée dans les 20 secondes s'affiche **immédiatement**, sans aucun aller-retour. Mesuré en test réel : passer d'Accueil à Contacts puis revenir en cliquant vite ne déclenche **plus aucun appel de données** ; seule la sonde de badges (« notifications », volontairement jamais cachée) continue de tourner.
- **Fraîcheur garantie** : toute écriture (création, modification, suppression — POST/PUT/DELETE) **vide le cache entier**, donc les pages réaffichent toujours des données à jour après une action (contact créé, email supprimé, tâche cochée…).
- **Requêtes en double éliminées** : si la même requête GET est déjà en cours, elle est **partagée** au lieu d'être relancée (utile quand on clique rapidement sur plusieurs pages).
- **Courses de navigation supprimées** : un compteur de navigation garantit que **la dernière page cliquée gagne toujours** — si une page plus ancienne finissait de charger après, elle est ignorée et la page demandée est réaffichée aussitôt (ses données sont déjà en cache : instantané). Fin des écrans qui « revenaient en arrière » ou restaient bloqués sur le squelette de chargement.
- **« Actualiser » reste un vrai rechargement** : les boutons « Actualiser » (menus Alertes, Dashboard n8n, Suivis, page suivi introuvable) et « Actualiser la sortie » des workflows vident désormais le cache puis réaffichent la page — données 100 % fraîches au clic, comme avant. La sortie n8n utilise un mode « jamais caché ».
- **Badges toujours à jour** : la sonde `notifications` (cloche, badge Email) est explicitement exclue du cache et continue de s'exécuter toutes les 30 s et après chaque action.

## 2. Vérifié sur téléphone (viewport 390 × 844, Chrome headless)

- Connexion, menu hamburger, ouverture/fermeture du menu latéral, navigation Accueil ↔ Contacts : **OK** — contenu affiché instantanément dès la deuxième visite d'une page.
- Aucune modification du design v5.6 (Attio × Twenty), des textes, des menus, des rôles ou de `server.mjs`.

| Fichier | Changements |
| --- | --- |
| `index.html` | Cache GET 20 s avec invalidation à l'écriture + partage des requêtes en vol (`api` / `_apiNet`) ; paramètre no-cache pour la sortie n8n ; `hardRoute()` branchée sur les boutons « Actualiser » ; garde anti-course `_ROUTE_SEQ` dans `route()` |
| `package.json` / `package-lock.json` | version 5.7.0 |
| `server.mjs`, design, textes, pages, rôles | **inchangés** |

## Conservé de la v5.6 (rappel) — design minimaliste Attio × Twenty

Version 5.6.0, construite sur la v5.5. **Toutes les fonctions existantes sont conservées** — cette version remplace **uniquement l'habillage visuel** : fini les dégradés bleus/violets et le fond « aurora », place à un **design minimaliste premium inspiré d'Attio × Twenty CRM** (surfaces blanches, gris neutres élégants, bordures fines, accent violet plat).

## 1. Nouvelle identité visuelle « Attio × Twenty » (refonte visuelle seule)

- **Surfaces blanches nettes** : cartes, tableaux, menus et fenêtres en blanc uni (plus de verre dépoli), fond d'application gris neutre très clair (`#f7f7f8`), **aucun halo aurora, aucune grille lumineuse** — le fond est redevenu une surface unie.
- **Accent violet plat** (inspiration Twenty) sans aucun dégradé : boutons principaux, élément de menu actif, liens, focus clavier, sélection. Le nom dans « Bonjour … » est en **violet plein** (plus de texte en dégradé).
- **Typographie raffinée et compacte** : titres de page 20 px / graisse 650 / interlettrage serré, chiffres KPI 22 px, en-têtes de tableaux en **capitales fines grises façon Attio** sur bandeau gris très clair.
- **Ombres ultra-discrètes** et **bordures fines** (`#e8e8eb`) : profondeur subtile sur les popovers et fenêtres modales seulement. Coins arrondis homogènes (8 px boutons/champs, 12 px cartes, 14 px fenêtres).
- **Composants retravaillés dans les deux modes** (clair **par défaut** + sombre graphite neutre *slate/zinc*, sans dominante bleue) : boutons, champs (fond blanc, focus violet sobre), tableaux, badges, barres de sélection, menus déroulants (action principale = **violet plat, texte blanc**), notifications, page Email, Assistant IA, barres de défilement fines, `prefers-reduced-motion` conservé.
- **Mode clair par défaut** : le premier lancement s'ouvre en clair (design Attio) ; chaque utilisateur qui avait choisi le mode sombre le conserve, et le bouton **Mode sombre / Mode clair** fonctionne comme avant.
- **Page de connexion refaite en clair** : fond gris neutre, carte blanche bordée d'une ombre douce, logo carré graphite, champs blancs à focus violet, bouton violet plein. Nom et logo de l'entreprise toujours affichés (Paramètres → Image de marque).

## 2. Ce qui ne change pas (périmètre strictement visuel)

- **Aucun contenu, aucune fonction, aucune page, aucune API, aucune base** : menus, textes, libellés, boutons (dont le **menu déroulant unique** avec son action principale en texte blanc), sous-menus repliables de la barre latérale, droits par rôle, module Email, Assistant IA, autobackup — tout est identique.
- La **chip de compte** en bas de barre latérale (avatar violet doux + nom affiché + rôle) est conservée, redessinée aux couleurs neutres.
- Les graphiques (barres n8n, donuts, barres de progression) suivent automatiquement la nouvelle palette via les variables CSS.

## Fichiers

| Fichier | Changements v5.6 |
|---|---|
| `index.html` | **Couche CSS finale remplacée** : `#v55` (Nébuleuse) → `#v56` (Attio × Twenty) — variables clair/sombre neutres, suppression des halos/grille (`body::before/::after`), surfaces pleines, boutons/champs/tableaux/menus/fenêtres redessinés, chip de compte recomplétée, **thème clair par défaut** (localStorage.t sinon « light ») ; **aucun JS métier modifié** |
| `server.mjs` | **Page de connexion redessinée en clair** (CSS seulement, halos aurora/grille supprimés) ; journal de démarrage v5.6 |
| `package.json` / `package-lock.json` | version 5.6.0 |
| `Dockerfile` / `.dockerignore` / `n8n-autobackup.json` | inchangés |

## Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable.
3. Redéployez — c'est tout. Le design s'applique immédiatement ; vos comptes, droits et données restent intacts.

---

# CRM v5.5 — Modifications apportées

Version 5.5.0, construite sur la v5.4 (comptes utilisateurs & rôles). **Toutes les fonctions existantes sont conservées** — cette version apporte **le nouvel habillage SaaS futuriste** (mode « Nébuleuse ») et **l'accueil personnalisé « Bonjour [votre nom] »**.

## 1. Accueil personnalisé — « Bonjour Yacine Seninai » (nouveau)

- Le titre de l'Accueil affiche maintenant **« Bonjour / Bonsoir » suivi du nom du compte connecté** (le nom est en dégradé violet→cyan). Salutation adaptée à l'heure : Bonjour (5 h–18 h), Bonsoir (18 h–5 h), Bonne nuit (avant 5 h).
- Le nom vient du nouveau champ **« Nom affiché »** de chaque compte (Administration → Utilisateurs → Modifier, ou à la création). **Sans nom affiché, l'identifiant de connexion est mis en forme** (première lettre de chaque mot en majuscule, points/tirets remplacés par des espaces : `yacine.seninai` → « Yacine Seninai »).
- Sous le titre : la **date du jour en français** + « Espace administrateur » ou « Votre espace » selon le rôle.
- Nouvelle **chip de compte en bas de la barre latérale** : avatar (initiale sur dégradé), nom affiché et rôle (Administrateur / Utilisateur). Elle se met à jour dès que vous modifiez votre propre compte.

## 2. Design SaaS futuriste — mode « Nébuleuse » (nouveau)

- **Le thème sombre devient le mode par défaut** (« Nébuleuse ») : fond bleu nuit profond, **fond aurora** (halos violet / cyan diffus) et **grille lumineuse** subtile en arrière-plan — l'esprit IA & automatisation. Le bouton **Mode sombre / Mode clair** reste disponible ; ceux qui avaient déjà choisi un mode le conservent.
- **Page de connexion refaite** : fond animé aurora + grille, **carte glass** (verre dépoli) bordée d'un liseré dégradé, logo à halo pulsant, champs sombres à focus lumineux, bouton dégradé violet→cyan. Elle affiche désormais **le nom et le logo de votre entreprise** (configurés dans Paramètres → Image de marque).
- **Cartes « glass »** (translucides, floutées) sur toute l'application, coins arrondis 16 px, bordures fines translucides ; les **KPI de l'Accueil** gagnent un liseré dégradé, de grands chiffres et un effet de survol.
- **Boutons principaux en dégradé** violet→cyan avec halo lumineux ; **élément de menu actif** avec pilule dégradée et barre lumineuse ; menus déroulants et fenêtres en verre dépoli ; barres de défilement fines ; focus clavier visible partout ; respects de `prefers-reduced-motion`.
- Le thème clair est lui aussi retouché (fond lavande, mêmes dégradés et halos, version douce) — l'application reste cohérente dans les deux modes.
- **Aucune fonction ne change** : uniquement le CSS et les nouveaux éléments ci-dessus. L'accessibilité clavier et la navigation mobile (menu balayable) sont conservées.

## 3. API & technique (nouveau)

- Table `users` : nouvelle colonne **`dname`** (nom affiché) — créée automatiquement au démarrage (SQLite comme PostgreSQL), rien à faire en base.
- `GET /api/auth/me` renvoie désormais **`dname`** ; `GET /api/users`, `POST /api/users` et `PUT /api/users/{id}` acceptent **`dname`** (80 caractères max, vide = effacé).
- OpenAPI 5.5.0 mise à jour (whoAmI, createUser, updateUser avec dname).

## Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable.
3. Redéployez — la colonne `dname` est ajoutée automatiquement. Ensuite : **Administration → Utilisateurs → Modifier** votre compte → **Nom affiché : « Yacine Seninai »** → l'Accueil dit « Bonjour Yacine Seninai ».

## Fichiers

| Fichier | Changements v5.5 |
|---|---|
| `server.mjs` | Colonne `users.dname` (CREATE + ALTER automatique) ; `authOf` et `/api/auth/me` renvoient `dname` ; `POST`/`PUT /api/users` acceptent `dname` ; `GET /api/users` le renvoie ; **page de connexion refaite** (aurora, glass, logo/nom d'entreprise via `/api/config`) ; OpenAPI 5.5.0 ; journal de démarrage v5.5 |
| `index.html` | **Habillage SaaS futuriste** (nouvelle couche CSS finale `#v55` : variables clair/sombre, aurora + grille en `body::before/::after`, cartes glass, KPI à liseré dégradé, boutons dégradés, menus/fenêtres verre, scrollbar fine, focus visible) ; **thème sombre par défaut** (localStorage.t sinon « dark ») ; **accueil personnalisé** (`dnName`/`greet`/`gsub`, titre « Bonjour … » avec dégradé de texte, date du jour) ; **chip de compte** en barre latérale (avatar, nom, rôle, mise à jour à la volée) ; formulaire Utilisateurs avec **« Nom affiché »** ; carte utilisateur avec avatar + nom affiché |
| `package.json` / `package-lock.json` | version 5.5.0 |
| `Dockerfile` / `.dockerignore` / `n8n-autobackup.json` | inchangés |

---

# CRM v5.4 — Modifications apportées

Version 5.4.0, construite sur la v5.3 (autobackup). **Toutes les fonctions existantes sont conservées** — cette version ajoute **les comptes utilisateurs & les rôles** : vous restez **l'administrateur**, vous créez des **comptes pour votre équipe** et vous décidez **ce que chacun peut voir**. Les listes **Contacts, Paiements et Contrats** sont partagées ; **Dashboard n8n, Email, Assistant IA (LibreChat) et Paramètres restent réservés** à l'administrateur — sauf si vous cochez explicitement l'accès pour quelqu'un.

## 1. Page « Utilisateurs » — créez les comptes et donnez l'accès à qui vous voulez (nouveau)

- Nouvelle rubrique **« Administration → Utilisateurs »** visible **uniquement par l'admin** (elle n'apparaît pas du tout dans le menu des autres comptes).
- Bouton **« Nouveau → Créer un utilisateur »** : identifiant de connexion, mot de passe, rôle (**Utilisateur** ou **Administrateur**) et **cases à cocher des rubriques autorisées** — Accueil, Contacts, Tâches, Alertes, Contrats, Paiements, Dashboard n8n, Email, Consignes du chatbot, Assistant IA, Mémoire IA, Sites et apps, Paramètres.
- **Accès par défaut d'un nouvel utilisateur** : Accueil + **Contacts + Contrats + Paiements** (partagés, comme demandé) + Tâches + Alertes. **Ni n8n, ni Email, ni IA, ni Paramètres** — sauf si vous cochez la case correspondante (« c'est moi qui donne accès à qui je veux »).
- Par compte : **Modifier** (identifiant, mot de passe — laisser vide pour ne pas le changer —, rôle, rubriques), **Désactiver / Réactiver** (le compte ne peut plus se connecter), **Supprimer**.
- Protections intégrées : impossible de **supprimer ou désactiver votre propre compte**, impossible de **retirer votre rôle admin** par erreur, impossible de **changer le rôle du dernier administrateur actif**. Un administrateur voit toujours tout.
- Date de **création** et **dernière connexion** affichées pour chaque compte.

## 2. Connexion multi-utilisateurs & pages adaptées à chaque compte (nouveau)

- L'écran de connexion accepte **tous les comptes** : l'admin et chaque utilisateur se connectent avec leur identifiant/mot de passe. Les mots de passe sont stockés **hachés (scrypt salé)** — jamais en clair, jamais renvoyés par l'API.
- **Votre compte admin est créé automatiquement au premier démarrage** avec les variables Coolify `ADMIN_USER` / `ADMIN_PASS` (comportement identique aux versions précédentes — rien à changer dans Coolify). Ces variables **restent valables en secours** ; pour l'usage quotidien, changez votre mot de passe dans Utilisateurs → Modifier.
- **Le menu s'adapte** : un utilisateur ne voit que les rubriques qui lui sont autorisées (les rubriques masquées sont aussi retirées du menu mobile). Les **« Suivis n8n »** et le lien **Paramètres** disparaissent sans les accès correspondants.
- **Le serveur protège aussi chaque API** (pas seulement l'affichage) : un utilisateur qui tente d'appeler une rubrique interdite reçoit « Accès refusé » (403). La **clé API** (`API_KEY`, utilisée par n8n, LibreChat, MCP et vos agents) conserve **tous les droits** — vos automatisations continuent de fonctionner sans aucune modification.
- Détails adaptés aux droits : la carte **« Automatisation n8n »** de l'Accueil est masquée sans accès n8n ; les **alertes « Email reçu »** (cloche 🔔, onglet Alertes, badge) ne s'affichent que si la rubrique Email est autorisée ; la **Mémoire IA** de la fiche contact reste silencieuse sans accès IA ; un lien ou une page interdite renvoie automatiquement à la première rubrique permise.
- **Protection des informations sensibles** : `/api/config` ne renvoie plus la **clé API**, les **adresses de webhooks** ni l'URL MCP aux comptes non-admin (sans accès Paramètres) ; `/api/settings` ne renvoie plus les **mots de passe** (mail, SMTP) ni les **tokens de webhooks** hors accès Paramètres.

## 3. API & intégrations (nouveau)

- `GET /api/auth/me` — compte connecté : identifiant, rôle, rubriques autorisées (l'interface s'adapte avec).
- `GET /api/users` (liste), `POST /api/users` `{username, pass, role, perms}`, `PUT /api/users/{id}` `{username?, pass?, role?, perms?, active?}`, `DELETE /api/users/{id}` — **admin uniquement**.
- Connexion : `POST /api/auth/login` identique (l'identifiant/mot de passe viennent d'un compte) — la session 30 jours contient maintenant le rôle.
- OpenAPI 5.4.0 mise à jour (whoAmI, listUsers, createUser, updateUser, deleteUser).

## Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable — `ADMIN_USER` / `ADMIN_PASS` servent à créer (et en secours) votre compte admin.
3. Redéployez — rien à faire en base : la table `users` est créée automatiquement (SQLite comme PostgreSQL) et votre compte admin y est recréé avec vos variables actuelles. Ensuite : **Administration → Utilisateurs** pour créer les comptes de votre équipe.

## Fichiers

| Fichier | Changements v5.4 |
|---|---|
| `server.mjs` | Table `users` (username UNIQUE, pass scrypt salé, role, perms JSON, active, last_login) ; bootstrap du compte admin ; login multi-comptes (secours ADMIN_USER/ADMIN_PASS) ; token signé avec uid + rôle ; `authOf`/`isAdmin`/`can` ; contrôle d'accès par rubrique sur toutes les API (n8n/trackers→n8n, emails→mail, chat→ai, chatbot→settings…, export/hooks→ADMIN, config/notifications ouverts, alertes « email » filtrées sans accès mail) ; endpoints `/api/users` + `/api/auth/me` avec protections (dernier admin, compte propre) ; `/api/config` et `/api/settings` assainis pour les non-admins ; OpenAPI 5.4.0 ; version journal 5.4 |
| `index.html` | `ME` + `can()` chargés au démarrage (`/api/auth/me`) ; NAV filtrée par droits + groupe **Administration → Utilisateurs** ; « Suivis n8n » et lien Paramètres conditionnels ; garde du routeur (redirection vers la première rubrique permise, page « Accès restreint ») ; page **Utilisateurs** (cartes par compte avec chips d'accès, menu Actions, formulaire créer/modifier avec cases de rubriques, activer/désactiver, supprimer) ; carte n8n de l'Accueil masquée sans droit ; fiche contact mémoire IA silencieuse sans droit IA ; Paramètres : carte n8n tolérante aux droits + carte Sécurité mise à jour |
| `package.json` / `package-lock.json` | version 5.4.0 |
| `Dockerfile` / `.dockerignore` / `n8n-autobackup.json` | inchangés |

---

# CRM v5.3 — Modifications apportées

Version 5.3.0, construite sur la v5.2 (menus + email PostgreSQL + Assistant IA mobile + colonnes contacts). **Toutes les fonctions existantes sont conservées** — cette version ajoute **l'AUTOBACKUP** : sauvegarde automatique de la base **chaque 24 h** avec **rotation sur 10 jours**, bouton **« Tout télécharger (ZIP) »** pour copier les sauvegardes **sur votre PC**, et une **automatisation n8n** prête à importer (déclenchement 24 h → sauvegarde → Google Drive).

## 1. Autobackup — sauvegarde automatique chaque 24 h (nouveau)

- **Activé dès le déploiement, sans réglage** : toutes les 24 h (vérification toutes les 10 minutes), le CRM crée une **sauvegarde complète de sa base** dans le dossier de données `backups/` (défaut `/data/backups`).
  - **PostgreSQL** (`POSTGRES_URL` connecté) → un fichier **`.sql`** complet et restaurable : schéma réel (tables, colonnes, clés, index), **toutes les données** (contacts, colonnes personnalisées, emails reçus et envoyés, alertes, réglages, conversations IA, suivis n8n…), séquences remises à niveau. Restauration dans une base vide : `psql -h HOTE -U UTILISATEUR -d BASE -f crm-backup-….sql`. Accents, apostrophes, backslash et HTML des emails gérés (dollar-quoting UTF-8).
  - **SQLite** (sans POSTGRES_URL) → un instantané **`.db`** cohérent (VACUUM INTO) : restauration en remplaçant `/data/crm.db`.
- **Rotation 10 jours** : les **10 dernières** sauvegardes automatiques sont conservées — à la **11ᵉ**, la **plus ancienne est écrasée** automatiquement. Vos sauvegardes « manuelles » ne sont jamais effacées par la rotation.
- **Aucun 2ᵉ PostgreSQL nécessaire** : les sauvegardes sont de simples fichiers dans le volume du serveur — elles survivent aux redéploiements (le volume `/data` est conservé).
- **Réglages (facultatifs)** via variables Coolify : `BACKUP_INTERVAL_H` (défaut 24), `BACKUP_KEEP` (défaut 10), `BACKUP_DIR` (défaut `/data/backups`).
- **Interrupteur dans l'application** : Paramètres → « 7 · Sauvegarde automatique » → bouton **Activer / Désactiver** (l'état est sauvegardé en base, il survit aux redémarrages).
- Une erreur de sauvegarde est affichée dans la carte (et notée dans le journal du serveur) — la base elle-même n'est jamais touchée par la sauvegarde (lecture seule).

## 2. Boutons de sauvegarde dans Paramètres → « 7 · Sauvegarde automatique » (nouveau)

- **« Sauvegarder maintenant »** : crée une sauvegarde complète immédiatement (bouton avec état « Sauvegarde en cours… », toast de confirmation avec nom de fichier et taille).
- **« Tout télécharger (ZIP) »** : **télécharge TOUTES les sauvegardes sur votre PC** en un seul ZIP (`crm-backups-AAAA-MM-JJ.zip`) avec un **LISEZMOI** (mode de restauration PostgreSQL/SQLite). ZIP construit par le serveur **sans nouvelle dépendance** (deflate natif).
- **Liste des sauvegardes** : tableau avec nom, date, taille, type (Auto/Manuelle) et pour chacune **« Télécharger »** (un seul fichier) et **Supprimer**.
- **Bandeaue d'état** : Autobackup actif/désactivé, intervalle, rétention, nombre de fichiers + taille totale, type de base (PostgreSQL `.sql` / SQLite `.db`), **dernière sauvegarde** (fichier + taille) et **prochaine sauvegarde** prévue.
- La carte affiche le dossier réel des sauvegardes et précise qu'**aucun 2ᵉ PostgreSQL n'est nécessaire**.

## 3. Autobackup automatisé avec n8n (nouveau)

- **Adresse hook n8n** : `https://VOTRE-CRM/api/hooks/backup/<token>` — un appel (GET ou POST) déclenche la sauvegarde (rotation 10 jours appliquée) et renvoie le résultat en JSON ; avec **`?download=1`** il renvoie **directement le fichier** de sauvegarde. L'adresse est affichée et copiable dans Paramètres → 7 · Sauvegarde automatique (bouton **Régénérer** pour invalider l'ancienne).
- **Workflow n8n prêt à importer** : bouton **« Télécharger le workflow n8n »** (le serveur génère le fichier `crm-autobackup-n8n.json` **avec votre adresse et votre token déjà remplis**). Le workflow contient :
  1. **Schedule Trigger** — toutes les 24 h ;
  2. **HTTP Request** — appelle le hook avec `?download=1` → reçoit le fichier de sauvegarde ;
  3. **Google Drive** — envoie le fichier sur votre Drive (connectez votre compte ; remplaçable par S3, OneDrive, email…).
  - Un exemplaire statique avec placeholders est aussi fourni : `n8n-autobackup.json`.
- **API / agents** : `GET /api/backup` (état + liste), `POST /api/backup/run`, `POST /api/backup/auto {on}`, `POST /api/backup/token`, `GET /api/backup/download/<fichier>`, `GET /api/backup/download-all` (ZIP), `GET /api/backup/latest?key=CLE` (dernier fichier, pour n8n/scripts), `GET /api/backup/n8n-workflow`, `DELETE /api/backup/<fichier>`. Événement sortant `backup.created` envoyé au webhook n8n à chaque sauvegarde. OpenAPI 5.3.0 mise à jour.

## Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile`, `.dockerignore` inchangés ; `n8n-autobackup.json` est un exemplaire du workflow, pas requis au déploiement).
2. **Variables** : aucune nouvelle variable obligatoire — l'autobackup est **actif par défaut** chaque 24 h avec rotation 10 jours (`BACKUP_INTERVAL_H`, `BACKUP_KEEP`, `BACKUP_DIR` facultatifs).
3. Redéployez — rien à faire en base : le dossier `backups/` est créé automatiquement dans le volume `/data`. Ensuite : **Paramètres → 7 · Sauvegarde automatique** pour tout piloter (état, sauvegarde immédiate, ZIP PC, workflow n8n).

## Fichiers

| Fichier | Changements v5.3 |
|---|---|
| `server.mjs` | Service AUTOBACKUP : `BACKUP_DIR`/`BACKUP_INTERVAL_H`/`BACKUP_KEEP`, `pgBackupSql()` (dump PostgreSQL complet : schéma pg_catalog + INSERT dollar-quoting + setval + index), instantané SQLite `VACUUM INTO`, `createBackup()` (rotation 10 AUTO conservées), `backupStatus()`, planificateur `backupTick` (10 min / intervalle 24 h) ; constructeur **ZIP** sans dépendance (CRC32 + deflate) + LISEZMOI ; endpoints `/api/backup` (état, run, auto, token, download, download-all, latest, n8n-workflow, DELETE) ; webhook public `/api/hooks/backup/<token>` (?download=1) ; `/api/config` renvoie `backupHookUrl` ; événement `backup.created` ; OpenAPI 5.3.0 (backupStatus, runBackup, latestBackup) |
| `index.html` | Paramètres : carte **« 7 · Sauvegarde automatique — Autobackup »** (bandeau état + prochaine/dernière, boutons « Sauvegarder maintenant » / « Tout télécharger (ZIP) » / Activer-Désactiver, tableau des sauvegardes avec Télécharger + Supprimer, section n8n : adresse copiable + Régénérer + « Télécharger le workflow n8n ») ; fonctions `V.bkLoad/bkRun/bkTog/bkDl/bkZip/bkDel/bkRegen/bkWf` ; helper `hs()` (tailles lisibles) ; lignes BACKUP_* dans « Variables Coolify » et tableau API |
| `n8n-autobackup.json` | Nouveau — workflow n8n « Autobackup quotidien » statique (placeholders) ; la version personnalisée (URL + token réels) se télécharge depuis Paramètres |
| `package.json` / `package-lock.json` | version 5.3.0 |
| `Dockerfile` | inchangé |

---

# CRM v5.2 — Modifications apportées

Version 5.2.0, construite sur la v5.1 (menus déroulants + colonnes contacts façon Google Sheets). **Toutes les fonctions existantes sont conservées** — cette version corrige les 4 problèmes signalés : **écriture bleue sur fond bleu dans les menus**, **configuration email perdue au redéploiement** (PostgreSQL + variables d'environnement), **Assistant IA inutilisable sur téléphone**, et **colonnes personnalisées introuvables à la création d'un contact**.

## 1. Menus déroulants : écriture BLANCHE sur le fond bleu (corrigé)

- Dans chaque menu déroulant, l'action principale (« Nouvel email », « Contact », « Modifier la fiche »…) était écrite **en bleu sur fond bleu** : illisible.
- Corrigé : **texte blanc** sur le dégradé bleu, au survol aussi — en mode clair **et** sombre.
- Autres corrections de comportement des menus : un élément de menu se **referme après le clic**, et ouvrir une fenêtre (Réglages, formulaires…) **referme toujours** le menu ouvert derrière.
- La page Email se rafraîchit désormais **sans recharger toute la page** quand un nouvel email arrive : le menu déroulant ouvert ne disparaît plus.

## 2. Email connecté à PostgreSQL et aux variables d'environnement (nouveau)

- **Fin de la configuration perdue au redéploiement** : la boîte email peut maintenant être configurée **par variables d'environnement dans Coolify** — elle survit aux redéploiements même si la base est vide.
  - Réception POP3 : `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER` (ou `MAIL_USERNAME`), `MAIL_PASS` (ou `MAIL_PASSWORD`), `MAIL_TLS` (`0` = sans chiffrement), `MAIL_ACTIVE` (`0` = surveillance désactivée).
  - Envoi SMTP : `SMTP_HOST`, `SMTP_PORT`, `SMTP_SEC` (`ssl` / `starttls` / `none`), `SMTP_USER` (ou `SMTP_USERNAME`), `SMTP_PASS` (ou `SMTP_PASSWORD`), `MAIL_FROM_NAME`, `MAIL_SIG` (signature HTML).
  - Priorité : valeur enregistrée dans **Réglages → Email** (base) sinon variable d'environnement sinon défaut. Les champs de Réglages restent modifiables et prioritaires.
- **PostgreSQL** : ajoutez simplement `POSTGRES_URL` (ex. `postgres://user:pass@hote:5432/crm`) dans Coolify — toutes les données (contacts, colonnes personnalisées, emails reçus et envoyés, réglages, alertes, conversations IA) passent sur PostgreSQL permanent. Le paquet `pg` est déjà inclus.
- **Visible dans l'application** : Réglages → Email affiche deux bandeaux — « Configuration protégée par variables d'environnement » (quand des variables sont définies) et « Persistance : PostgreSQL connecté » ou « Persistance : SQLite (volume /data) » avec l'explication pour passer à PostgreSQL. Le journal de démarrage du serveur l'indique aussi.

## 3. Assistant IA corrigé sur téléphone (corrigé)

- Sur mobile, la conversation était inutilisable : on ne voyait pas les messages et on ne pouvait **ni monter ni descendre**.
- Corrigé :
  - La fenêtre de chat tient désormais dans l'écran **visible** du téléphone (`100dvh` au lieu de `100vh`, la hauteur ne tient plus compte de la barre d'adresse du navigateur) — la zone de saisie reste accessible, le clavier ne masque plus la discussion.
  - Les animations d'ouverture (transformations CSS) sont **désactivées sur mobile** : elles bloquaient le défilement tactile à l'intérieur de la conversation sur iOS.
  - Défilement tactile amélioré (`-webkit-overflow-scrolling: touch`, rebond contenu) — on peut **monter et descendre** dans la discussion au doigt.
  - Les suggestions (« Rédige un message de relance… ») **reviennent à la ligne** au lieu de déborder hors de l'écran.

## 4. Colonnes personnalisées : le bug « colonne introuvable » est réglé (corrigé)

- **Cause trouvée** : la vue « Tous les contacts » filtrait les lignes avec `folder_id = "all"` — le tableau restait **vide** (0 contact, 0 colonne) même avec des contacts existants. C'est pourquoi le contact créé et ses colonnes n'apparaissaient pas.
- Corrigé (3 endroits) : « Tous les contacts » affiche bien **tous les contacts** avec **toutes les colonnes globales**.
- **Les colonnes personnalisées sont maintenant dans le formulaire de contact** :
  - « Nouveau contact » et « Modifier la fiche » affichent une section **« Colonnes personnalisées »** : colonnes globales + colonnes du dossier choisi.
  - Si vous changez le dossier dans le formulaire, la liste des colonnes **s'actualise instantanément** (valeurs saisies conservées).
  - Les valeurs sont **enregistrées avec la fiche** et affichées sur la page du contact — y compris pour un contact **sans dossier** (les colonnes globales s'affichent désormais aussi dans ce cas).
- Toujours façon Google Sheets : création/suppression de colonnes depuis le menu « Colonnes ▾ », renommage au survol d'un titre, modification d'une cellule au clic.

## Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json`, `package-lock.json` par ceux de ce dossier (`Dockerfile`, `.dockerignore` inchangés).
2. **Variables recommandées** :
   - `POSTGRES_URL` — persistance permanente (sinon SQLite du volume `/data`) ;
   - `MAIL_HOST` / `MAIL_PORT` / `MAIL_USER` / `MAIL_PASS` — réception, survit aux redéploiements ;
   - `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` — envoi, survit aux redéploiements ;
   - (facultatif) `MAIL_FROM_NAME`, `MAIL_SIG`, `MAIL_TLS`, `MAIL_ACTIVE`, `SMTP_SEC`.
3. Redéployez — rien à faire en base : les tables sont créées automatiquement (SQLite comme PostgreSQL).

## Fichiers

| Fichier | Changements v5.2 |
|---|---|
| `index.html` | Menu déroulant : action principale en **texte blanc** (`.mpit.p` sur dégradé, clair + sombre), fermeture au clic d'élément (`V.ddClose()`), fermeture à l'ouverture d'une fenêtre (`dlg()`), Email : rafraîchissement liste seule (`V.mailList()`) à l'arrivée d'un email ; **bug « Tous les contacts » vide corrigé** (filtre `folder_id="all"`, 3 occurrences) ; formulaires contact : section « Colonnes personnalisées » dynamique (`V.ccAttach/ccRender/ccCollect`, valeurs conservées au changement de dossier, enregistrées en `custom_data`) ; fiche contact : colonnes globales affichées même sans dossier ; Assistant IA mobile : `100dvh`, animations désactivées, défilement tactile, suggestions à la ligne ; Réglages → Email : bandeaux variables d'environnement + persistance |
| `server.mjs` | `mailCfg()` / `smtpCfg()` : repli sur variables d'environnement `MAIL_*` / `SMTP_*` ; `mailEnvSource` ; `/api/emails/status` renvoie `envPop`, `envSmtp`, `dbType` ; journal de démarrage détaillé (type de base, source de config) ; version API 5.2.0 |
| `package.json` / `package-lock.json` | version 5.2.0 |
| `Dockerfile` / `.dockerignore` | inchangés |

---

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
