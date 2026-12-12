# CRM v4.6 — Modifications apportées

Version 4.6.0, construite sur la v4.5 (contacts façon Google Sheets : dossiers, cases à cocher, actions groupées, colonnes personnalisées). Toutes les fonctions sont conservées.

Cette version répond aux deux demandes :

1. **Une interface épurée** : les gros blocs d'explications (comment connecter l'API, les formats JSON, les exemples curl…) ne s'affichent plus en plein milieu des pages — **tout est maintenant dans Paramètres, replié** sous un petit « ▸ Détails » qu'on ouvre seulement au besoin.
2. **Import façon Google Sheets** : sur Contacts, un bouton **« Importer »** permet de **récupérer vos feuilles Google Sheets** — fichier CSV, copier-coller de cellules, ou adresse de la feuille partagée — et **les colonnes suivent** : chaque colonne reconnue devient un champ du contact, les autres deviennent **des colonnes personnalisées du dossier**, comme sur Google Sheets.

---

## 1. Fini le trop-plein de texte : tout ce qui explique « comment brancher » est dans Paramètres

- **Page Contacts** : le paragraphe d'explication sous les dossiers et la carte d'aide ont été **supprimés** — la grille des dossiers s'affiche seule, façon Google Drive.
- **Tableau des contacts** : la phrase « Cliquez sur une cellule… » dans la barre d'actions a été **retirée** ; le menu « Colonnes » garde une seule ligne d'astuce.
- **Consignes du chatbot** : le long paragraphe d'introduction est remplacé par une ligne.
- **Sous-titres raccourcis** : Alertes (« Reçues de n8n et générées automatiquement par le CRM »), Historique archivé, états vides.
- **Paramètres** : chaque rubrique (Webhook Contact, Webhook Alertes, API CRM, MCP agents IA) garde **une description d'une ligne + l'adresse + les boutons Copier / Régénérer / Test**, et la documentation complète (champs acceptés, exemple curl, format JSON du message, tableau des endpoints, liste des 17 outils MCP, branchement n8n / Claude / ChatGPT) est **repliée dans un bloc « ▸ Détails »** — un clic l'ouvre, un clic la referme. Rien n'est perdu, tout est au même endroit.

## 2. Importer vos feuilles Google Sheets (Contacts)

Nouveau bouton **« Importer »** :
- dans la **liste des dossiers** (à côté de « Nouveau dossier ») ;
- dans la **barre d'outils du tableau** (à côté de « CSV »).

L'assistant propose **trois sources** :

| Source | Comment faire |
|---|---|
| **Fichier CSV** | Dans Google Sheets : Fichier → Télécharger → CSV, puis choisissez le fichier (CSV ou TSV acceptés) |
| **Copier-coller** | Sélectionnez les cellules dans Google Sheets, Ctrl+C, collez dans la fenêtre, « Analyser » |
| **Feuille Google Sheets** | Collez l'adresse de la feuille — elle doit être partagée « Tout le monde avec le lien ». Le serveur va la lire tout seul (export CSV public de Google) |

Ensuite, l'assistant montre **l'aperçu des premières lignes** et **le mapping de chaque colonne** :

- Les en-têtes **reconnus automatiquement** (nom, prénom, email, téléphone, WhatsApp, profile, vous êtes, entreprise, formation souhaitée, statut, date d'inscription, envois, commentaire, source, tags, notes — en français ou anglais, accents et majuscules ignorés) sont pré-sélectionnés ;
- Chaque colonne peut être changée à la main (liste déroulante) : champ du contact, **« Colonne personnalisée du dossier »**, ou **« Ignorer »** ;
- Les colonnes non reconnues deviennent par défaut **des colonnes personnalisées du dossier** (max 25 par dossier, comme pour l'ajout manuel) — vos colonnes Sheets se retrouvent donc dans le tableau du CRM, modifiables en ligne ;
- Choisissez le **dossier de classement** : nouveau dossier (pré-rempli avec le nom du fichier ou de la feuille Google), dossier existant, ou « Sans dossier » ;
- Option **« Ignorer les doublons »** (même email ou même téléphone) cochée par défaut — un ré-import ne crée jamais de doubles ;
- Les dates « 12/05/2024 » sont converties au format du CRM ; 5 000 lignes maximum par import.

À la fin : résumé (« N contact(s) importé(s) · M doublon(s) ignoré(s) · K colonne(s) créée(s) ») et bouton **« Ouvrir le dossier »**.

## 3. Côté serveur

- **`POST /api/contacts/import`** : crée le dossier au besoin, les colonnes personnalisées des en-têtes mappés « custom », puis les contacts (avec leurs valeurs de colonnes personnalisées en JSON), ignore les doublons (email ou téléphone), journalise dans l'historique et notifie n8n (`contacts.imported`). Fonctionne sur **SQLite et PostgreSQL** sans migration.
- **`POST /api/contacts/import/fetch`** : télécharge une feuille Google Sheets partagée via l'export CSV public de Google (endpoint gviz), récupère le **titre de la feuille** (suffixe « - Google Drive/Sheets » retiré) et renvoie le CSV à l'interface. Feuille non partagée → message clair invitant à la partager ou à passer par le CSV.
- Les deux endpoints sont protégés par la session **et** la clé API, comme le reste.

## 4. Conservé de la v4.5 (rappel)

- Contacts façon Google Sheets : **liste des dossiers d'abord**, tableau avec **cases à cocher** (tout cocher / quelques-uns), **Déplacer vers**, **Supprimer la sélection**, **Tout supprimer**, **Export CSV**, **« + Colonne »** avec renommage / suppression au survol et saisie en ligne.
- Barre latérale réductible, menu mobile, corbeille des suivis, Assistant IA (conversations, agents), sortie (output) des workflows n8n, journal des envois, connexion par identifiant/mot de passe, MCP CRM (17 outils), API CRM (Bearer API_KEY) avec `custom_data` dans `/openapi.json`.

## 5. Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json` par ceux de ce dossier (`package-lock.json`, `Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable obligatoire.
3. Redéployez. **Aucune migration manuelle** — vos contacts, dossiers, colonnes, tâches, contrats et paiements existants sont conservés.

## 6. Fichiers

| Fichier | Changements v4.6 |
|---|---|
| `server.mjs` | **`POST /api/contacts/import`** (dossier + colonnes personnalisées + contacts, doublons ignorés, journalisation, événement n8n) et **`POST /api/contacts/import/fetch`** (lecture d'une feuille Google Sheets partagée via l'export CSV gviz + titre de la feuille) ; helper `nDate` (normalisation des dates) ; version 4.6.0 |
| `index.html` | **Assistant d'import** : bouton « Importer » dans les dossiers et le tableau, 3 sources (fichier CSV/TSV, copier-coller, adresse de feuille partagée), parseur CSV/TSV (séparateur auto, guillemets), **mapping automatique des en-têtes** avec liste déroulante par colonne, aperçu des 4 premières lignes, choix du dossier, option anti-doublons, écran de résultat ; **interface épurée** : textes d'aide retirés des pages Contacts / chatbot / sous-titres, documentation technique de Paramètres repliée dans des blocs « ▸ Détails » ; styles v4.6 |
| `package.json` | version 4.6.0 |
| `Dockerfile` / `.dockerignore` / `package-lock.json` | inchangés |
