# CRM v4.3 — Modifications apportées

Version 4.3.0, construite sur la v4.2 (barre latérale réductible, menu mobile, animations IA, sortie des workflows). Toutes les fonctions sont conservées.

Cette version apporte : **des dossiers pour classer vos contacts**, **un tableau de contacts entièrement réorganisé** avec vos colonnes et la **modification en un clic**, et **une petite corbeille à côté de chaque suivi** dans le menu pour le supprimer quand vous voulez.

---

## 1. Contacts : des dossiers pour tout classer

En haut de l'onglet Contacts, une rangée de dossiers :

- **« Tous les contacts »** + un dossier par groupe que vous créez, chacun avec son **nombre de contacts**.
- Bouton **« + Nouveau dossier »** : donnez un nom (par exemple « Prospects Formation », « Clients Entreprise »), le dossier apparaît aussitôt.
- **Clic sur un dossier** : seuls les contacts de ce dossier s'affichent. La pastille active est surlignée.
- Au survol d'un dossier : deux petites icônes — **crayon** (renommer) et **corbeille** (supprimer). Supprimer un dossier **ne supprime jamais les contacts** : ils repassent simplement « sans dossier ».
- Le dossier de chaque contact apparaît sous son nom dans le tableau (petite étiquette avec l'icône dossier).
- Nouveau contact depuis le formulaire : si votre formulaire envoie un champ `dossier` (ou `folder`, `liste`, `groupe`…), le contact est **rangé automatiquement** dans ce dossier — créé au besoin. Un nouveau contact créé pendant que vous consultez un dossier y est rangé directement.
- Nouveau champ dans les formulaires « Nouveau contact » et « Modifier le contact » : **Dossier** (liste déroulante).

## 2. Le tableau de contacts : vos colonnes, bien organisées, modifiables

Le tableau affiche maintenant exactement vos colonnes, dans cet ordre :

**Nom · Prénom · Adresse email · Profile · Numéro WhatsApp · Vous êtes · Entreprise · Formation souhaitée · Date inscription · Envois · Statut · actions**

- **Modifier en un clic** : cliquez sur une cellule (prénom, email, profile, WhatsApp, vous êtes, entreprise, formation, date d'inscription, envois…) — elle devient un champ de saisie. **Entrée** (ou clic ailleurs) enregistre tout de suite, **Échap** annule. Le **Nom** se modifie avec le petit crayon au survol.
- **« Vous êtes »** : champ avec suggestions (Particulier, Entreprise, Indépendant, Étudiant, Salarié, Fonctionnaire, Autre) — ou tapez ce que vous voulez.
- **Statut** : menu déroulant comme avant (Nouveau, Contacté, Qualifié, Client, Perdu).
- **Tri** : cliquez sur un titre de colonne pour trier (flèche ↑ / ↓), recliquez pour inverser.
- **Date inscription** : sélecteur de date. **Envois** : nombre (0, 1, 2…).
- La fiche complète d'un client (clic sur son nom) montre aussi tous les nouveaux champs : Prénom, WhatsApp, Profile, Vous êtes, Entreprise, Formation, Statut, Date d'inscription, Envois, Commentaire.
- Le **formulaire complet** (« Nouveau contact » / « Modifier ») contient tous ces champs, en deux fois plus lisibles que l'ancien.

## 3. Suivis : une corbeille à côté de chaque suivi dans le menu

- Dans la barre latérale, **chaque suivi n8n affiche une petite corbeille** à droite de son nom (au survol ; toujours légèrement visible sur smartphone).
- Un clic → confirmation → le suivi est supprimé, **avec ses archivages**. Si vous étiez sur ce suivi, vous êtes ramené au Dashboard n8n.
- La corbeille est cachée quand la barre latérale est réduite en icônes (pour ne pas gêner), et sur la carte « Mes suivis » de l'accueil un bouton corbeille complète le bouton d'ouverture.

## 4. Conservé de la v4.2 (rappel)

- **Barre latérale réductible** (bouton « Réduire le menu », 66 px en icônes, mémorisé) et **menu mobile interactif** (tiroir, balayage, fermeture automatique).
- **Assistant IA** : animations professionnelles (cascade à l'ouverture, messages en montée douce, points de réflexion, bouton d'envoi animé).
- **Sortie (output) des workflows** : carte « Sortie du workflow » sur le tableau de bord et sur chaque suivi, avec sélecteur de nœud — `GET /api/n8n/output`.
- **Paramètres** : toutes les connexions au même endroit (1 · Webhook Contact, 2 · Webhook Alertes n8n, 3 · API CRM, 4 · MCP agents IA, 5 · Chatbot), avec Copier / Régénérer / tests.
- **MCP CRM** : `POST /mcp?token=VOTRE_CLE` — **17 outils** désormais : les 15 de la v4.1 + **`list_folders`** (lister les dossiers) et **`create_folder`** (créer un dossier). `create_contact` et `update_contact` acceptent aussi `folder_id` ou `folder` (nom, créé au besoin) et tous les nouveaux champs (prenom, whatsapp, profile, vous_etes, date_inscription, envois).
- **API CRM** (Bearer API_KEY) et **webhook alertes n8n** inchangés.

## 5. Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json` par ceux de ce dossier (`package-lock.json`, `Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable obligatoire.
3. Redéployez. **Aucune migration manuelle** : les nouveaux champs et la table `folders` sont créés au démarrage, sur SQLite comme sur PostgreSQL. Vos contacts et suivis existants sont conservés.

## 6. Fichiers

| Fichier | Changements v4.3 |
|---|---|
| `server.mjs` | table `folders` + colonnes contacts (`prenom`, `whatsapp`, `profile`, `vous_etes`, `date_inscription`, `envois`, `folder_id`) ; routes dossiers (`GET/POST/PUT/DELETE /api/folders`, suppression qui garde les contacts) ; filtre `folder_id` + recherche étendue sur `GET /api/contacts` ; webhook formulaire enrichi (nouveaux champs + champ `dossier` qui crée/réutilise le dossier) ; suppression d'un suivi qui efface ses archivages ; MCP : 2 nouveaux outils, filtre par dossier, champs étendus, version 4.3.0 |
| `index.html` | rangée de dossiers avec compteurs, création/renommage/suppression ; tableau réorganisé (11 colonnes) avec édition en un clic + tri par colonne ; formulaires contact complets (dont Dossier, Vous êtes avec suggestions, Date, Envois) ; corbeille sur chaque suivi du menu + carte « Mes suivis » ; fiche client avec nouveaux champs ; textes Paramètres mis à jour ; styles dédiés (corbeille masquée si barre réduite, visible en léger sur mobile) |
| `package.json` | version 4.3.0 |
| `Dockerfile` / `.dockerignore` / `package-lock.json` | inchangés |
