# CRM v4.7 — Modifications apportées

Version 4.7.0, construite sur la v4.6 (contacts façon Google Sheets + import). **Toutes les fonctions sont conservées** — cette version ne change que l'habillage : l'interface entière adopte un style **« SaaS UI kit »** moderne, comparable aux grands outils SaaS actuels.

## Le nouveau design en détail

- **Palette raffinée** : fond gris clair légèrement plus profond, surfaces blanches, bordures plus discrètes, accents indigo conservés — et un **mode sombre entièrement recalibré** (fond presque noir, surfaces et bordures redessinées, mêmes garanties de contraste que la v4.2).
- **Boutons** : bouton principal en **dégradé indigo** avec ombre colorée et léger reflet intérieur ; boutons secondaires blancs avec bordure fine ; **anneaux de focus visibles** sur tous les éléments interactifs (navigation au clavier).
- **Typographie** : Inter en police variable (graisse 400→800), chiffres et titres resserrés, en-têtes de page plus affirmés.
- **Cartes & KPI** : coins plus arrondis (16 px), ombres douces à deux niveaux, icônes KPI en pastilles colorées plus grandes, chiffres plus grands et plus gras.
- **Tableaux** : en-têtes plus compacts et plus lisibles, lignes plus aérées, la ligne **cochée** (cases à cocher Google Sheets) se surligne légèrement.
- **Barre latérale** : élément actif en **pastille indigo** (plus de barre latérale dure), sections et libellés harmonisés ; réduction en icônes et menu mobile inchangés.
- **Modales** : coins 18 px, ombre profonde à deux niveaux, arrière-plan flouté plus doux.
- **Formulaire de connexion** : mêmes couleurs et mêmes rayons que l'application (police Inter, bouton dégradé, focus rings).
- **Divers** : toasts en pastille sombre, scrollbars fines, états vides encadrés de pointillés, cartes de dossiers façon Google Drive repolies, barre de sélection multiple teintée indigo, assistant d'import et documentation repliée inchangés.

## Aucun changement côté serveur (sauf cosmétique)

- Page de connexion réhabillée ; version MCP renvoyée en `4.7.0`.
- **Aucune migration, aucune nouvelle variable d'environnement** : remplissez `server.mjs`, `index.html`, `package.json` et redéployez.

## Conservé de la v4.6 (rappel)

- **Interface épurée** : toute la documentation technique (API, webhooks, JSON, curl, endpoints, outils MCP) reste repliée dans Paramètres sous « ▸ Détails ».
- **Contacts façon Google Sheets** : liste des dossiers d'abord, tableau avec **cases à cocher** (tout cocher / quelques-uns), **Déplacer vers**, **Supprimer la sélection**, **Tout supprimer**, **Export CSV**, **« + Colonne »** avec renommage / suppression au survol et saisie en ligne.
- **Import façon Google Sheets** : bouton « Importer » (fichier CSV/TSV, copier-coller de cellules, adresse de feuille partagée), mapping automatique des colonnes, aperçu, choix du dossier, option anti-doublons, résumé final.
- Barre latérale réductible, menu mobile, corbeille des suivis, Assistant IA (conversations, agents), sortie (output) des workflows n8n, journal des envois, connexion identifiant/mot de passe, MCP CRM (17 outils), API CRM (Bearer API_KEY) avec `custom_data` dans `/openapi.json`.

## Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json` par ceux de ce dossier (`package-lock.json`, `Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable obligatoire.
3. Redéployez. **Aucune migration manuelle** — vos contacts, dossiers, colonnes, tâches, contrats et paiements existants sont conservés.

## Fichiers

| Fichier | Changements v4.7 |
|---|---|
| `index.html` | Bloc `v47` en fin de `<head>` : tokens clair/sombre redéfinis, boutons dégradés + focus rings, cartes/KPI/tableaux/modales/toasts/scrollbars repolisés, barre latérale en pastille, dossiers et barre de sélection façon Sheets repolisés ; police Inter variable (400..800) ; aucun changement fonctionnel |
| `server.mjs` | Page de connexion réhabillée (Inter, dégradé, focus rings) ; version MCP `4.7.0` ; rien d'autre |
| `package.json` | version 4.7.0 |
| `Dockerfile` / `.dockerignore` / `package-lock.json` | inchangés |
