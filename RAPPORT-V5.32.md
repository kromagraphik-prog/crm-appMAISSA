# RAPPORT V5.32 — Navigation par intention, en-têtes contextuels, couche d'expérience

> Date : 18 décembre 2026 — application « CRM n8n », base : archive v5.31.2.
> Objectif : appliquer le plan de correction recommandé à l'issue de l'audit statique v5.31.2, **sans retirer aucun correctif v5.31.x** et **sans réintroduire la refonte visuelle v5.30.2** retirée à la demande du client.

## 1. Ce qui a été fait

### 1.1 Navigation par intention (barre latérale)

| Rubrique | Contenu |
| --- | --- |
| **Pilotage** | Accueil, Tâches, Agenda |
| **Clients** | Contacts, Alertes, Contrats, Paiements |
| **Communication** | Email, WhatsApp, Modèles de messages |
| **Automatisation** | Automatisations n8n, Instructions du chatbot, **Suivis n8n** (sous-bloc en retrait) |
| **Données** | Documents, Sites et ressources, Assistant IA, Base de connaissances IA |
| **Administration** | Utilisateurs, Journal système |

- Les « Suivis n8n » ne s'affichent plus comme une section détachée qui densifie la barre latérale : ils apparaissent **uniquement à l'intérieur** de la rubrique Automatisation, avec leur bouton « + » de création conservé.
- « Assistant IA » n'apparaissait pas explicitement dans le plan d'audit ; il a été rattaché à la rubrique **Données** (il s'appuie sur la Base de connaissances IA). Choix d'implémentation assumé, sans perte d'accès.
- La sélection active, les badges (alertes, email) et le repli du menu (`data-sb="1"`) fonctionnent comme avant.

### 1.2 Intitulés rendus explicites

| Avant | Après |
| --- | --- |
| Dashboard n8n | Automatisations n8n |
| Modèles | Modèles de messages |
| Consignes du chatbot | Instructions du chatbot |
| Mémoire IA | Base de connaissances IA |
| Sites et apps | Sites et ressources |
| Journal des erreurs | Journal système |
| (sections) Général / Vigilance / Outils | Pilotage / Clients / Communication / Données |

Les libellés sont mis à jour partout où ils servaient : barre latérale, titres de pages, écran de gestion des permissions (`SECT_LB`), dictionnaires de traduction **anglais et arabe** (les anciennes clés restent acceptées pour compatibilité).

### 1.3 En-têtes contextuels

- **Phrase d'objectif** sous le titre de chaque page, issue d'un référentiel central (`PGSUB`), sauf si la page fournit la sienne (Accueil, Utilisateurs, Envois WhatsApp, fiches détaillées). Exemples : Contacts — « Gérez vos clients, prospects et relations. » ; Contrats — « Suivez vos contrats : échéances, renouvellements et rappels automatiques. »
- **Aide contextuelle courte** (`PGHELP`) : un bouton **« ? »** dans la barre d'actions des écrans complexes ouvre une petite carte expliquant le fonctionnement de la page (configurations requises, règles de rappels J-30/J-15/J-7, quotas WhatsApp, permissions…). La carte est détachée vers `<body>` et **bornée au viewport** (même mécanique que les menus déroulants v5.31).
- **Action principale visible, secondaires en menu** : ce principe était déjà en place via les menus déroulants « Nouveau / Actions » par page ; il est conservé, avec les boutons primaires (`.p`) mis en valeur par la couche visuelle ci-dessous.

### 1.4 Hiérarchie visuelle (couche homogène, style `v532`)

- Jetons d'espacement `--s1/--s2/--s3/--s4` = **8 / 12 / 16 / 24 px**.
- Titres de pages à 22 px (700), phrase d'objectif à 13,5 px limitée à 68 caractères/ligne ; contenu principal borné à **1280 px**.
- Boutons **primaire** (rempli, `.p`) / **secondaire** (fond doux, `.s`) / **danger** (teinté rouge, `.g`) visuellement distincts ; anneau de **focus visible** au clavier sur boutons, liens et champs.
- États vides plus lisibles (padding 28 px, interlignage 1.6).
- Formulaires en colonne simple, libellés au-dessus des champs (déjà le cas) ; **nouveau** : l'erreur d'enregistrement (doublon, validation serveur, exception réseau) s'affiche **dans le formulaire** en carte rouge, au-dessus des champs, et le bouton se verrouille pendant l'envoi — plus de fenêtre qui se ferme sans explication.

### 1.5 Responsive

- **Tableaux → cartes sous 720 px** : les tableaux principaux (hors modales, hors tableaux à `colspan`) sont convertis en cartes « LIBELLÉ : valeur » via les libellés recopiés des en-têtes (`tblCards()` exécuté à chaque rendu de page) ; retour à la ligne et hauteur automatique forcés en mode carte.
- **Zones tactiles ≥ 44 px** sous 640 px : liens de navigation (y compris Suivis n8n), boutons, onglets, boutons-menu et bouton-fermeture du tiroir.
- **Modales plein écran sous 640 px** et **saisies à 16 px** (anti-zoom iOS) : déjà en place en v5.31.1, conservées.
- **Tiroir latéral sous 980 px** avec fermeture au clic hors menu, à Échap, au balayage et après navigation : déjà en place, conservé (couvre le seuil 900 px demandé).
- **Actions principales accessibles sur mobile** : la barre d'en-tête est collante ; sous 560 px le titre et les actions se replient en colonne (comportement existant conservé).

## 2. Validation effectuée (navigateur réel, Châteauneuf-sur-serveur local)

Serveur lancé localement (`node server.mjs`, SQLite embarqué via `DATA_DIR`, `INDEX_FILE` pointant sur l'archive), session administrateur créée, assistant de première installation complété pour neutraliser la fenêtre d'accueil. Contrôles aux **4 tailles d'écran du plan d'audit** (1280, 834, 390, 360).

- **76 contrôles page × viewport** (19 pages × 4 tailles) par un détecteur de débordement réel : largeur de fenêtre, conteneur principal `#m`, et chaque élément qui déborde sans conteneur défilable prévu — plus présence de la phrase d'objectif, du bouton d'aide « ? » et du nombre de tableaux convertis en cartes.
- **8 états superposés** contrôlés à 390 px (et modale + menu à 1280 px) : tiroir latéral ouvert, menu déroulant « Nouveau » ouvert, cloche de notifications ouverte, modale « Nouveau contact », formulaire avec erreur affichée, aide « ? » ouverte, thème sombre, modale+menu à 1280 px.
- **Revue visuelle** des captures d'écran (1280 et 390 px) : navigation par intention, sous-bloc Suivis n8n en retrait, en-têtes contextuels, cartes-tables, formulaires colonne simple.
- Tests projet : `node --test` → **46/46 réussis** (2 ignorés : intégration PostgreSQL sans serveur Postgres, comme en v5.31.2) ; `node --check server.mjs` et vérification syntaxique des 5 blocs `<script>` de `index.html` → OK.

### 2.1 Défauts réellement trouvés par la validation, puis corrigés (v5.32)

Le détecteur a d'abord signalé **9 défauts sur 76 contrôles** (dont plusieurs existaient déjà en v5.31.2), tous corrigés dans la même passe — le passage final est **0 défaut sur 76 contrôles + 8 états superposés** :

1. **Bloc « Jours avant l'échéance / Canaux » (Modèles de messages)** et **lignes de formulaires Paramètres/WhatsApp** : divs flex inline `min-width:220–260px` non rétractables → sous 480 px elles débordaient de 14 à 84 px. Corrigé : sous 480 px ces lignes se rétractent et s'empilent (`min-width:0; flex-basis:100%`), les menus déroulants fermés ne sont pas visés.
2. **Champ « Jours avant l'échéance »** : largeur intrinsèque 236 px sans `max-width` → débordement à 360 px. Corrigé : `#m input/select/textarea { max-width:100% }`.
3. **Tableaux Paramètres (fournisseurs POP3, doc API)** : jetons longs (`outlook.office365.com`, `/api/contacts/{id}`) incassables → débordement 94–124 px. Corrigé : `overflow-wrap:anywhere` sur `p, code, .mono, td` de la zone principale.
4. **Carte « 7 · Sauvegarde automatique »** : boutons « Sauvegarder maintenant » / « Tout télécharger (ZIP) » en `white-space:nowrap` → 207 px dans 164 px. Corrigé : sous 480 px le texte des boutons passe à la ligne.
5. **Journal système** : bouton « Vider » avec classe `d` (largeur icône 30 px) portant un texte → débordement 6–13 px. Corrigé : classe `g` (bouton danger standard).
6. **Tableau des sauvegardes (Paramètres)** rendu en asynchrone : jamais converti en cartes car le marquage ne tournait qu'au rendu initial. Corrigé : `MutationObserver` sur `#m` qui relance `tblCards()` après chaque mise à jour du DOM (anti-rebond 150 ms).
7. **Recherche globale** : placeholder tronqué à 390 px. Corrigé : placeholder court « Rechercher… » sous 640 px + largeur fluide `clamp(120px, 40vw, 300px)`.

### 2.2 Note sur le cache PWA pendant la validation

Le service worker (PWA) a d'abord resservi l'ancien `index.html` depuis le cache `crm-v5.32`, donnant l'impression que des correctifs ne s'appliquaient pas ; après désenregistrement du SW et purge des caches, toutes les mesures ci-dessus ont été confirmées sur le HTML frais. À déploiement réel, le nom de cache ayant changé (`crm-v5.32` vs `crm-v5.31.2`), les clients repartiront proprement (l'activation supprime les anciens caches).

## 3. Points restés volontairement inchangés

- **Design général** : la refonte Attio/Twenty complète n'est pas réintroduite (elle avait été retirée en v5.31.1 à la demande du client) ; la couche v5.32 ajoute la cohérence et la clarté sans changer l'identité visuelle.
- **Validation des champs champ par champ** : les erreurs serveur s'affichent dans le formulaire ; la mise en évidence du champ fautif précis nécessiterait des règles de validation par champ (non disponibles dans les définitions actuelles des formulaires).
- **Petits tableaux à `colspan`** (rare) : conservés en mode défilement horizontal plutôt que convertis en cartes, pour éviter des libellés faux.
