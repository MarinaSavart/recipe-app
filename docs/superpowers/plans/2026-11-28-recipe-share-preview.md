# Partage de recettes avec aperçu WhatsApp — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objectif :** un bouton « Partager » sur la page recette, et un aperçu riche
(photo, titre, résumé) quand le lien est collé dans WhatsApp.

**Architecture :** une réécriture Vercel conditionnée par le user-agent envoie les robots
d'aperçu vers une nouvelle route publique du backend, `/share/recipes/{id}`. Cette route
renvoie une page HTML minimale avec les balises Open Graph. Son `og:image` pointe sur
`/share/recipes/{id}/image.jpg`, une image JPEG de 1200×630 générée par Pillow et gardée
dans `uploads/previews/`. Les humains continuent de recevoir l'appli React.

**Stack :** FastAPI + SQLAlchemy async, Pillow (nouvelle dépendance), React 19 + TS,
`vercel.json`.

**Spec :** `docs/superpowers/specs/2026-11-28-recipe-share-preview-design.md`

## Contraintes globales

- **Tests et commits :** le CLAUDE.md du projet passe avant cette méthode. On **n'écrit
  pas de tests** et on **ne commite pas** sans demande explicite de Marina. Chaque tâche
  se termine donc par une vérification manuelle (commande et résultat attendu), sans
  étape de test automatisé ni de commit.
- **Dépendance :** une seule nouvelle dépendance, `Pillow`, épinglée dans
  `backend/requirements.txt` (dernière version stable, avec wheels arm64 pour Python 3.13).
- **Config :** `FRONTEND_URL` et `PUBLIC_API_URL` dans `app/config.py`, avec les valeurs de
  prod `https://recipe-app-eight-tan.vercel.app` et
  `https://southcriminals.tail6b79d2.ts.net`, sans slash final.
- **URL du backend :** l'URL absolue de `og:image` se construit **à partir de
  `PUBLIC_API_URL`**, jamais à partir de la requête. Derrière Tailscale Funnel, FastAPI
  voit du `http`.
- **Chemins exacts :** pas de slash final dans les routes. Une redirection due à un slash
  devient `http` derrière Funnel.
- **Données exposées :** rien d'autre que ce que montre déjà la page publique (titre,
  description, portions, temps, photo). Jamais `user_id` ni l'email de l'auteur.
- **I/O bloquante :** le travail de Pillow passe par `asyncio.to_thread`.
- **Code :** en anglais. Le texte visible par l'utilisateur est en français, BEM strict
  en SCSS.

## Points à surveiller en revue

1. Un titre ou une description qui contient `"`, `<` ou `&` : le HTML d'aperçu doit les
   échapper (`html.escape(..., quote=True)`) sans casser les balises meta.
2. Une photo PNG avec transparence, ou en mode `P`/`LA` : elle doit être convertie en RGB
   sur fond blanc avant l'enregistrement JPEG, sans exception.
3. Une recette sans photo, ou dont la photo est une URL externe (`http…`) : la page
   d'aperçu s'affiche sans `og:image`, et la route image répond 404.
4. Un fichier photo référencé en base mais absent du disque : la route image répond 404,
   pas 500, et la page d'aperçu omet `og:image`.
5. Une recette inexistante ou un id non numérique : 404 (ou 422 de FastAPI) sur la route
   d'aperçu, et la règle Vercel (`:id(\d+)`) ignore les ids non numériques.

Chaque point est vérifié dans l'étape « Vérifier » de la tâche concernée.

---

### Tâche 1 : génération de l'image d'aperçu (backend)

**Fichiers :**
- Créer : `backend/app/services/share_preview.py`
- Modifier : `backend/requirements.txt` (ajouter `Pillow==<version>`)

**Interfaces :**
- Produit :
  - `PREVIEWS_DIR: Path = UPLOADS_DIR / "previews"`, avec `UPLOADS_DIR` importé de
    `app.services.storage` ;
  - `local_photo_path(recipe: Recipe) -> Path | None` : renvoie
    `Path(recipe.thumbnail_url.lstrip("/"))` si `thumbnail_url` commence par
    `/uploads/` et que le fichier existe, sinon `None` ;
  - `async def get_preview_image(recipe: Recipe) -> Path | None` : renvoie le chemin du
    JPEG d'aperçu, en le générant s'il n'existe pas encore, ou `None` sans photo locale.

- [ ] **Étape 1 : ajouter Pillow** à `requirements.txt`, puis
  `venv\Scripts\pip install -r requirements.txt`.
- [ ] **Étape 2 : écrire `share_preview.py`.**
  - Nom du fichier d'aperçu : `PREVIEWS_DIR / f"{recipe.id}-{source.stem}.jpg"`. Le nom de
    la photo d'origine fait partie du nom, donc changer la photo produit un nouvel aperçu.
  - Si le fichier existe déjà, le renvoyer tel quel.
  - Sinon, appeler `asyncio.to_thread(_render_preview, source, target)`. La fonction
    `_render_preview(source: Path, target: Path) -> None` :
    - ouvre l'image et applique `ImageOps.exif_transpose` ;
    - si le mode n'est pas `RGB`, colle l'image sur un fond blanc ;
    - applique `ImageOps.fit(img, (1200, 630), Image.Resampling.LANCZOS)` ;
    - enregistre avec `quality=80, optimize=True, progressive=True` ;
    - crée `PREVIEWS_DIR` avec `mkdir(parents=True, exist_ok=True)`.
  - Écrire d'abord dans un fichier temporaire (`target.with_suffix(".tmp")`), puis faire
    `replace()`, pour qu'une requête concurrente ne lise pas un fichier à moitié écrit.
  - Une photo illisible (`UnidentifiedImageError`, `OSError`) est journalisée avec
    `logger.warning` et renvoie `None`.
- [ ] **Étape 3 : vérifier.** `venv\Scripts\python -c "import app.services.share_preview"`
  ne lève aucune erreur. La vérification du rendu se fait par HTTP dans la Tâche 2, Étape 3 :
  `uploads/previews/<id>-<stem>.jpg` doit exister, faire 1200×630 et peser moins de
  300 Ko. Contrôler aussi avec une PNG transparente (point de revue 2).

### Tâche 2 : routes d'aperçu publiques (backend)

**Fichiers :**
- Créer : `backend/app/routers/share.py`
- Modifier :
  - `backend/app/config.py` : `FRONTEND_URL: str = "http://localhost:5173"`,
    `PUBLIC_API_URL: str = "http://localhost:8742"` ;
  - `backend/app/main.py` : `app.include_router(share_router)` ;
  - `backend/.env.example` : ajouter les deux variables avec un commentaire.

**Interfaces :**
- Consomme : `recipe_service.get_or_404(recipe_id, db)` et
  `share_preview.get_preview_image(recipe)` / `local_photo_path(recipe)` (Tâche 1).
- Produit :
  - `GET /share/recipes/{recipe_id}` → `HTMLResponse` (200, ou 404 si la recette
    n'existe pas) ;
  - `GET /share/recipes/{recipe_id}/image.jpg` → `FileResponse` (`image/jpeg`, en-tête
    `Cache-Control: public, max-age=86400`), ou 404.
  - La Tâche 3 s'appuie sur le chemin exact `/share/recipes/{id}`.

- [ ] **Étape 1 : config et `.env.example`** comme ci-dessus.
- [ ] **Étape 2 : écrire `share.py`**, avec `router = APIRouter(prefix="/share",
  tags=["share"])` et deux endpoints `async def` sans dépendance d'auth.
  - `build_preview_description(recipe: Recipe) -> str` (fonction pure dans le routeur, ou
    dans `share_preview.py`) :
    - si la description est non vide, l'espace normalisé, tronquée à 160 caractères
      avec `…` ;
    - sinon, les parties `"{n} portion(s)"` (singulier pour 1) et `"{total} min"` (si
      prép. + cuisson > 0), jointes par `" · "` ;
    - si tout est vide : `"Une recette Mise en Bouche"`.
  - `render_share_page(recipe: Recipe, image_url: str | None) -> str` produit le HTML :
    - `<html lang="fr">`, `<meta charset="utf-8">`, et `<title>` = titre de la recette ;
    - `og:type=article`, `og:site_name=Mise en Bouche`, `og:title`, `og:description` ;
    - `og:url={FRONTEND_URL}/recipes/{id}` ;
    - si `image_url` : `og:image`, `og:image:width=1200`, `og:image:height=630`,
      `og:image:type=image/jpeg` ;
    - `twitter:card=summary_large_image` ;
    - `<meta http-equiv="refresh" content="0; url={og:url}">` et un lien de secours dans
      le `<body>` ;
    - toutes les valeurs passées par `html.escape(..., quote=True)`.
  - `image_url` vaut `f"{PUBLIC_API_URL}/share/recipes/{id}/image.jpg"` si
    `local_photo_path(recipe)` n'est pas `None`, sinon `None`. On ne génère pas l'image
    dans la route HTML, pour qu'elle reste rapide.
  - La route image renvoie 404 avec `detail="Aucune image d'aperçu"` si
    `get_preview_image` renvoie `None`.
- [ ] **Étape 3 : vérifier** (backend lancé sur 8742) :
  - `curl -s http://localhost:8742/share/recipes/<id>` affiche le HTML avec les balises OG
    et un `og:url` qui pointe sur `FRONTEND_URL`.
  - `curl -s -o NUL -w "%{http_code} %{size_download}\n" http://localhost:8742/share/recipes/<id>/image.jpg`
    renvoie `200` et moins de 300 000 octets.
  - Pour les points de revue 1, 3 et 4 :
    - une recette dont le titre contient `"` : le HTML reste valide ;
    - une recette sans photo : pas de `og:image`, et l'image répond `404` ;
    - `.../share/recipes/999999` répond `404`.

### Tâche 3 : réécriture Vercel pour les robots

**Fichiers :**
- Modifier : `frontend/vercel.json`

**Interfaces :**
- Consomme : `GET /share/recipes/{id}` (Tâche 2) sur
  `https://southcriminals.tail6b79d2.ts.net`.

- [ ] **Étape 1 : ajouter la réécriture en tête de `rewrites`**, avant la règle actuelle :

  ```json
  {
    "source": "/recipes/:id(\\d+)",
    "has": [{ "type": "header", "key": "user-agent",
              "value": "(?i).*(whatsapp|facebookexternalhit|facebot|telegrambot|twitterbot|slackbot|discordbot|linkedinbot).*" }],
    "destination": "https://southcriminals.tail6b79d2.ts.net/share/recipes/:id"
  }
  ```

- [ ] **Étape 2 : vérifier** (après le déploiement du backend sur le Pi, puis du front) :
  - `curl -s -A "WhatsApp/2.23.20.0" https://recipe-app-eight-tan.vercel.app/recipes/<id>`
    renvoie le HTML OG ;
  - sans `-A`, la même URL renvoie l'`index.html` de l'appli React ;
  - `/recipes/new` avec l'user-agent WhatsApp renvoie l'appli React (point de revue 5) ;
  - test réel : coller le lien dans une conversation WhatsApp.

### Tâche 4 : bouton « Partager » (frontend)

**Fichiers :**
- Créer : `frontend/src/utils/share.ts`
- Modifier :
  - `frontend/src/pages/RecipeDetail.tsx` ;
  - `frontend/src/styles/_pages.scss` (style de la confirmation, si besoin).

**Interfaces :**
- Produit :
  - `buildRecipeShareUrl(origin: string, recipeId: number) -> string` →
    `` `${origin}/recipes/${recipeId}` ``, sans `?portions` ;
  - `async function shareRecipe(title: string, url: string): Promise<'shared' | 'copied' | 'cancelled'>` :
    - si `navigator.share` existe, appelle `navigator.share({ title, url })` et renvoie
      `'shared'`. Une `AbortError` (l'utilisateur a fermé le menu) renvoie `'cancelled'` ;
    - sinon, appelle `navigator.clipboard.writeText(url)` et renvoie `'copied'` ;
    - les autres erreurs sont relancées.
  - `shareRecipe` touche à une API du navigateur : elle va dans `utils/share.ts`, à côté
    de la fonction pure, pour garder le composant sans logique.

- [ ] **Étape 1 : écrire `utils/share.ts`.**
- [ ] **Étape 2 : ajouter le bouton dans `RecipeDetail`.**
  - Bouton `btn-ghost` « 🔗 Partager », visible pour **tout le monde**. Il est donc placé
    hors du bloc `{user && …}` des actions : on rend toujours `detail__actions`, et seuls
    Modifier, Supprimer et Favoris restent conditionnés.
  - Le handler appelle `shareRecipe(recipe.title, buildRecipeShareUrl(window.location.origin, recipe.id))`.
  - Si le résultat vaut `'copied'`, le libellé du bouton devient « ✅ Lien copié » pendant
    2 s (`useState` + `setTimeout` dans le handler, pas d'effet).
  - En cas d'erreur, le libellé devient « ⚠️ Copie impossible » pendant 2 s.
- [ ] **Étape 3 : vérifier.**
  - `npx tsc -b` et `npx eslint src/pages/RecipeDetail.tsx src/utils/share.ts` ne
    signalent rien.
  - `npx vitest run` passe toujours.
  - Avec `npm run dev`, sur ordinateur : le clic copie l'URL et affiche « Lien copié ».
  - Un visiteur non connecté voit le bouton.

---

## Déploiement (à faire par Marina)

1. Sur le Pi, ajouter dans `backend/.env` :
   - `FRONTEND_URL=https://recipe-app-eight-tan.vercel.app`
   - `PUBLIC_API_URL=https://southcriminals.tail6b79d2.ts.net`
2. Sur le Pi : `git pull` puis `docker compose up -d --build api`.
3. Pousser le front, qui sera déployé par Vercel, puis faire les vérifications de la
   Tâche 3.
