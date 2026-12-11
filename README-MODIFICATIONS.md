# CRM v4.4 — Modifications apportées

Version 4.4.0, construite sur la v4.3 (dossiers de contacts, tableau réorganisé, corbeille des suivis). Toutes les fonctions sont conservées.

Cette version apporte : **la correction des bugs « t.filter is not a function » (Tâches) et « l.map is not a function » (Contrats, Paiements)**, **la sélection multiple des contacts** — tout cocher, ou cocher 1, 10… puis **les déplacer vers un dossier en un clic** —, **des dossiers bien rangés** avec leurs comptes de contacts, et **des colonnes masquables** pour gagner de la place. La carte « Formulaire connecté » disparaît au profit de cette barre de sélection.

---

## 1. Bugs corrigés : Tâches, Contrats et Paiements ne plantent plus

- **Cause trouvée** : sur votre serveur (mode PostgreSQL), la liste Tâches/Contrats/Paiements utilisait une requête avec paramètre numéroté (`?1`) et un filtre non protégé : une valeur vide ou non numérique (`?contact_id=`, `?contact_id=abc`) faisait renvoyer une **erreur 500** au lieu de la liste. Le navigateur recevait alors un objet au lieu d'un tableau → « t.filter is not a function » / « l.map is not a function ». Le même genre d'erreur pouvait toucher la liste des dossiers.
- **Corrigé des deux côtés, pour que ça ne puisse plus arriver, quel que soit votre hébergement** :
  - `server.mjs` : requêtes réécrites sans paramètre numéroté, avec l'identifiant **strictement numérique** (une valeur vide ou invalide est ignorée au lieu de faire planter PostgreSQL). La liste des dossiers utilise un `GROUP BY` standard identique sur SQLite et PostgreSQL.
  - `index.html` : nouvelle fonction **`apiList`** — chaque liste affichée (Tâches, Contrats, Paiements, Contacts, Dossiers, suivis, workflows n8n…) renvoie **toujours un tableau**. Si le serveur renvoyait quand même une erreur, elle est affichée en **notification** et la page reste utilisable : plus jamais de page cassée par ce type de bug.
- Vérifié sur SQLite **et** sur PostgreSQL avec tous les cas limites (`?contact_id=`, `?contact_id=abc`, `?folder_id=xyz`…) : tout renvoie une liste valide.

## 2. Contacts : sélection multiple et déplacement groupé vers un dossier

À la place de l'ancienne carte « Formulaire connecté », une **barre de sélection** s'affiche en permanence au-dessus du tableau :

- **Colonne de cases à cocher** devant chaque contact, et **« Tout cocher »** dans la barre (et dans l'en-tête du tableau) : cochez **1, 10 ou tous** les contacts.
- La barre affiche en direct **« 2 sélectionnés »** (ou 5, 20…) et le bouton **« Déplacer »** qui s'active.
- **« Déplacer vers : »** — choisissez le dossier dans la liste (ou « — Sans dossier — » pour retirer les contacts de leur dossier), cliquez **Déplacer** : c'est fait en **une seule requête** (nouveau endpoint `POST /api/contacts/move`), même pour des dizaines de contacts.
- La sélection s'applique à ce qui est affiché : si vous êtes dans un dossier ou après une recherche, « Tout cocher » coche exactement les contacts visibles.
- L'ancien bouton « Adresse & options dans Paramètres » a disparu ; l'adresse du webhook du formulaire reste dans **Paramètres → 1 · Webhook Contact**, et les inscriptions continuent d'arriver automatiquement, rangées dans le dossier indiqué par le formulaire (champ `dossier`).

## 3. Dossiers bien rangés pour chaque groupe de contacts

- Les dossiers s'affichent **triés par nom**, chacun avec **le nombre réel de contacts qu'il contient** (compté sur votre liste, pas une estimation) : « Tous les contacts (N) », chaque dossier, **« Sans dossier (N) »**, puis « + Nouveau dossier ».
- **Filtre instantané** : cliquer un dossier affiche aussitôt son groupe de contacts (calculé dans le navigateur, sans recharger la page).
- Sur un dossier vide, le message vous guide : « allez dans Tous les contacts, cochez des contacts puis déplacez-les ici ».
- Renommer et supprimer un dossier (au survol) fonctionnent comme avant — supprimer un dossier **ne supprime jamais les contacts**, ils repassent « sans dossier ».

## 4. Colonnes masquables : gardez la place que vous voulez

- Nouveau bouton **« Colonnes »** à côté de la recherche : un menu liste **toutes les colonnes** du tableau (Nom, Prénom, Adresse email, Profile, Numéro WhatsApp, Vous êtes, Entreprise, Formation souhaitée, Date inscription, Envois, Statut).
- **Décochez** une colonne → elle disparaît du tableau et il reste plus de place pour les autres. **Recochez-la** → elle revient. La colonne **Nom** reste toujours affichée (c'est le lien vers la fiche client).
- Le réglage est **mémorisé dans le navigateur** : vos choix restent après une déconnexion ou un rechargement.
- La modification en un clic, le tri et le Statut fonctionnent sur toutes les colonnes visibles, comme avant.

## 5. Conservé de la v4.3 (rappel)

- **Dossiers de contacts** : classement par dossier, rangement automatique des inscriptions du formulaire (champ `dossier`), formulaire contact complet (Prénom, WhatsApp, Profile, Vous êtes, Entreprise, Formation souhaitée, Date inscription, Envois, Statut, Commentaire, Dossier).
- **Corbeille** à côté de chaque suivi dans le menu latéral (+ carte « Mes suivis »), suppression avec ses archivages.
- **Barre latérale réductible** et **menu mobile interactif** (tiroir, balayage), animations IA, sortie (output) des workflows n8n.
- **Paramètres** : toutes les connexions au même endroit (Webhook Contact, Webhook Alertes n8n, API CRM, MCP agents IA, Chatbot) avec Copier / Régénérer / tests.
- **MCP CRM** (`POST /mcp?token=VOTRE_CLE`, 17 outils) et **API CRM** (Bearer API_KEY) inchangés.

## 6. Déploiement (Coolify)

1. Remplacez `server.mjs`, `index.html`, `package.json` par ceux de ce dossier (`package-lock.json`, `Dockerfile`, `.dockerignore` inchangés).
2. **Variables** : aucune nouvelle variable obligatoire.
3. Redéployez. **Aucune migration manuelle** : rien à changer en base, vos contacts, dossiers, tâches, contrats et paiements existants sont conservés.

## 7. Fichiers

| Fichier | Changements v4.4 |
|---|---|
| `server.mjs` | listes Tâches/Contrats/Paiements réécrites sans paramètre numéroté + filtre `contact_id` strictement numérique (fini les 500 PostgreSQL) ; dossiers en `GROUP BY` standard ; **`POST /api/contacts/move`** : déplacement groupé des contacts cochés vers un dossier (ou « sans dossier ») avec journalisation ; filtre `folder_id` de `GET /api/contacts` sécurisé ; version 4.4.0 |
| `index.html` | **`apiList`** : toutes les listes blindées (tableau garanti, erreur en notification) ; colonne de cases à cocher + **barre de sélection** (« Tout cocher », compteur live, « Déplacer vers ») à la place de « Formulaire connecté » ; dossiers triés avec comptes réels + chip « Sans dossier » + filtre instantané ; menu **« Colonnes »** (masquer/afficher, mémorisé) ; bouton Déplacer et boutons désactivés stylés ; vues n8n durcées ; textes et aides mis à jour |
| `package.json` | version 4.4.0 |
| `Dockerfile` / `.dockerignore` / `package-lock.json` | inchangés |
