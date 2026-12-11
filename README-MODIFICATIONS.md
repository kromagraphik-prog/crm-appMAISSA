# CRM v4.5 — Modifications apportées

Version 4.5.0, construite sur la v4.4 (sélection multiple, colonnes masquables, bugs Tâches/Contrats/Paiements corrigés). Toutes les fonctions sont conservées.

Cette version transforme l'onglet **Contacts façon Google Sheets**, comme demandé :

1. **Cliquer sur « Contacts » affiche d'abord LA LISTE DES DOSSIERS** (cartes façon Google Drive : « Tous les contacts », chaque dossier avec son nombre de contacts, « Sans dossier », « + Nouveau dossier »).
2. **Cliquer sur un dossier ouvre son tableau** : cochez **tout ou quelques-uns**, puis **Supprimer** la sélection, **Tout supprimer**, **Déplacer** vers un autre dossier — et **Export CSV** en bonus.
3. **Les colonnes sont gérées comme sur Google Sheets** : bouton **« + Colonne »** pour ajouter une colonne personnalisée au dossier, **renommer** et **supprimer** une colonne au survol de son titre, **saisie directe dans les cellules**. Chaque dossier a ses propres colonnes, stockées en base.

---

## 1. Contacts s'ouvre sur la liste des dossiers

- La page **Contacts** montre maintenant une **grille de cartes dossier** : « Tous les contacts (N) », chaque dossier trié par nom avec **son nombre réel de contacts**, « Sans dossier (N) », puis la carte **« + Nouveau dossier »**.
- **Au survol d'une carte** : petits boutons **Renommer** et **Supprimer le dossier** (supprimer un dossier ne supprime jamais les contacts, ils repassent « sans dossier »).
- Un clic sur une carte ouvre le **tableau du dossier** ; un bouton **« ← Dossiers »** ramène à la liste à tout moment. Les adresses `#contacts/all`, `#contacts/none` et `#contacts/f/<id>` permettent le retour arrière du navigateur.

## 2. Dans un dossier : cocher, déplacer, supprimer — comme demandé

- **Colonne de cases à cocher** devant chaque contact + **« Tout cocher »** (dans la barre et dans l'en-tête) : cochez 1, 10 ou tous les contacts affichés.
- La barre d'actions au-dessus du tableau affiche en direct **« N sélectionné(s) »** et les fonctions :
  - **Déplacer vers** : choisissez le dossier de destination (ou « — Sans dossier — ») → déplacement groupé en une seule requête (inchangé, `POST /api/contacts/move`) ;
  - **Supprimer (N)** : supprime uniquement les contacts cochés — **nouveau endpoint `POST /api/contacts/delete`**, avec **confirmation** ;
  - **Tout supprimer (N)** : supprime **tous les contacts affichés** du dossier courant (ou de « Tous les contacts » / « Sans dossier »), avec **confirmation nommant le dossier et le nombre** ;
  - **CSV** (bonus) : exporte les contacts affichés avec les colonnes visibles + vos colonnes personnalisées (s'ouvre dans Excel / Google Sheets).
- La recherche ne casse rien : « Tout cocher » et « Tout supprimer » s'appliquent exactement aux contacts **affichés**.

## 3. Colonnes façon Google Sheets : ajouter, renommer, supprimer, saisir

- **« + Colonne »** (à côté de la recherche, dans un dossier) : crée une **colonne personnalisée** propre à ce dossier (ex. « Avancement », « Référence », « Note de suivi »). Maximum 25 par dossier, nom unique.
- **Au survol du titre d'une colonne personnalisée** : boutons **Renommer** et **Supprimer** (confirmation). Les colonnes standard (Nom, Prénom, Email…) restent **masquables** via le menu « Colonnes », comme en v4.4.
- **Saisie directe** : cliquez sur une cellule d'une colonne personnalisée, tapez, **Entrée** — la valeur est enregistrée et visible aussi sur la fiche du contact. Tri alphabétique disponible sur ces colonnes (clic sur le titre).
- **Côté serveur** : nouvelle table `contact_columns` (dossier, nom, position) et valeurs stockées en JSON dans `contacts.custom_data` — même comportement sur **SQLite et PostgreSQL**, aucune migration manuelle.

## 4. Fiche contact complétée

- La fiche d'un contact affiche désormais **ses colonnes personnalisées** (celles du dossier, valeurs non vides) sous les champs standard.

## 5. Conservé de la v4.4 (rappel)

- **Sélection multiple + déplacement groupé**, **dossiers triés avec compteurs réels**, **colonnes masquables mémorisées** (menu « Colonnes »).
- **Corbeille** à côté de chaque suivi du menu latéral, **barre latérale réductible**, **menu mobile** (tiroir, balayage), **animations IA**, **sortie (output) des workflows n8n**.
- **Paramètres** : toutes les connexions au même endroit (Webhook Contact, Webhook Alertes n8n, API CRM, MCP agents IA, Chatbot) avec Copier / Régénérer / tests.
- **MCP CRM** (`POST /mcp?token=VOTRE_CLE`, 17 outils) et **API CRM** (Bearer API_KEY) inchangés — `custom_data` ajouté au schéma des contacts dans `/openapi.json`.

## 6. Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json` par ceux de ce dossier (`package-lock.json`, `Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable obligatoire.
3. Redéployez. **Aucune migration manuelle** : la table `contact_columns` et la colonne `contacts.custom_data` sont créées automatiquement au démarrage ; vos contacts, dossiers, tâches, contrats et paiements existants sont conservés.

## 7. Fichiers

| Fichier | Changements v4.5 |
|---|---|
| `server.mjs` | table `contact_columns` + colonne `contacts.custom_data` (SQLite & PostgreSQL) ; **endpoints colonnes** : `GET/POST /api/contacts/columns`, `PUT/DELETE /api/contacts/columns/{id}` (nom unique, max 25/dossier, journalisation) ; **`POST /api/contacts/delete`** : suppression groupée des contacts cochés avec journalisation ; `custom_data` accepté par `PUT /api/contacts/{id}` et ajouté au schéma OpenAPI ; version 4.5.0 |
| `index.html` | **vue dossiers** en grille (cartes avec compteurs, renommer/supprimer au survol, « + Nouveau dossier ») affichée en premier ; navigation par adresses `#contacts`, `#contacts/all`, `#contacts/none`, `#contacts/f/<id>` ; **barre d'actions** : Tout cocher, Déplacer vers, **Supprimer la sélection**, **Tout supprimer**, **Export CSV** ; **colonnes personnalisées** : « + Colonne », renommer/supprimer au survol du titre, saisie en ligne dans les cellules, tri ; fiche contact enrichie des colonnes du dossier ; styles v4.5 (cartes dossier, en-têtes de colonnes, boutons rouges de suppression) |
| `package.json` | version 4.5.0 |
| `Dockerfile` / `.dockerignore` / `package-lock.json` | inchangés |
