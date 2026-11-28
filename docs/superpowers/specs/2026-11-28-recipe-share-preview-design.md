# Partage de recettes avec aperçu WhatsApp — design

Date : 2026-11-28 · Taille : petit chantier (design court)

## Intention

Marina partage des recettes avec des amis sur WhatsApp. En cliquant, ils doivent voir la
recette, même sans compte (déjà possible : la page `/recipes/:id` est publique). Dans la
conversation, le lien doit s'afficher comme une carte avec la **photo**, le titre et un
résumé, pour donner envie de cliquer.

## Objectifs / non-objectifs

- **Objectifs :**
  - un bouton « Partager » sur la page recette ;
  - un aperçu riche (titre, résumé, photo) pour les robots d'aperçu ;
  - une URL partagée qui reste l'adresse Vercel.
- **Non-objectifs :**
  - partage de menus (il existe déjà, avec un autre mécanisme) ;
  - statistiques de partage ;
  - liens privés ou à durée limitée ;
  - aperçu pour les recettes dont la photo est une URL externe (anciennes importations).
- **Anti-objectifs :**
  - casser la navigation des vrais visiteurs sur Vercel ;
  - exposer autre chose que ce qu'affiche déjà la page publique ;
  - un lien partagé qui montre le domaine `ts.net` du Pi.

## Approches considérées

1. **Règle Vercel par user-agent → page d'aperçu du backend** (*choisie*). Les robots
   (WhatsApp, Facebook, Telegram…) reçoivent une page HTML minimale avec les balises
   Open Graph, et les humains reçoivent l'appli React comme aujourd'hui. Il faut maintenir
   la liste des robots, mais c'est une ligne de config.
2. Lien de partage qui pointe sur le backend, puis redirige : écartée, le domaine `ts.net`
   serait visible dans WhatsApp.
3. Fonction serveur Vercel qui injecte les métas pour tout le monde : écartée, plus de code,
   un nouvel environnement d'exécution et un appel au Pi à chaque visite.

Pour la photo : **Pillow** (nouvelle dépendance, acceptée explicitement) génère une version
légère de l'image d'aperçu, parce que les photos importées peuvent peser jusqu'à 5 Mo.

## Design

### Backend

- Nouveau routeur `app/routers/share.py`, public (sans auth) :
  - `GET /share/recipes/{id}` renvoie du HTML avec `og:title`, `og:description`, `og:image`,
    `og:url`, `og:type=article`, `twitter:card=summary_large_image`, plus un
    `<meta http-equiv="refresh">` vers la page front, au cas où un humain arriverait là.
    Le texte est échappé en HTML. Une recette inexistante renvoie 404.
  - `og:description` : la description de la recette, tronquée à environ 160 caractères ;
    sinon un résumé du type « 4 portions · 45 min ».
  - `GET /share/recipes/{id}/image.jpg` sert la version d'aperçu de la photo.
- Nouveau service `app/services/share_preview.py` : génère avec Pillow une image JPEG
  de 1200×630 (recadrée pour remplir le cadre), qualité ~80, dans
  `uploads/previews/{id}-{nom_photo}.jpg`. Le nom de la photo d'origine fait partie du
  nom du fichier, donc changer la photo produit un nouvel aperçu. La génération est
  déléguée à `asyncio.to_thread`. Si la recette n'a pas de photo locale (`/uploads/...`),
  pas de `og:image`.
- Nouvelles variables de config :
  - `FRONTEND_URL` (ex. `https://recipe-app-eight-tan.vercel.app`) pour `og:url` et la
    redirection ;
  - `PUBLIC_API_URL` (ex. `https://southcriminals.tail6b79d2.ts.net`) pour l'URL absolue de
    `og:image`. On ne peut pas la déduire de la requête : derrière Funnel, FastAPI voit du
    `http`.
- `Pillow` ajouté à `requirements.txt` (il existe des wheels arm64 / Python 3.13).

### Vercel (`frontend/vercel.json`)

- Une réécriture placée **avant** la règle actuelle : source `/recipes/:id(\d+)`, condition
  `has` sur l'en-tête `user-agent` (regex insensible à la casse :
  `whatsapp|facebookexternalhit|facebot|telegrambot|twitterbot|slackbot|discordbot|linkedinbot`),
  destination `https://southcriminals.tail6b79d2.ts.net/share/recipes/:id`.
- L'URL du backend est écrite en dur dans `vercel.json` (Vercel ne lit pas les variables
  d'environnement dans les rewrites).

### Frontend

- Bouton « 🔗 Partager » sur `RecipeDetail`, visible pour tout le monde, y compris les
  visiteurs non connectés :
  - si `navigator.share` existe (téléphone), il ouvre le menu de partage du système avec
    le titre et l'URL ;
  - sinon, il copie l'URL dans le presse-papiers et affiche une confirmation brève.
- L'URL partagée est `window.location.origin + /recipes/:id`, sans le paramètre
  `?portions`.

## Laissé au constructeur

- Le style exact du bouton et de la confirmation « Lien copié ».
- L'ordre des balises et le contenu exact du HTML d'aperçu.
- La gestion des photos PNG avec transparence (fond blanc, par exemple).

## Vérification

- `curl -A "WhatsApp/2.23" https://<vercel>/recipes/<id>` renvoie le HTML avec les
  balises OG.
- L'image d'aperçu fait moins de 300 Ko.
- Un test réel en collant un lien dans WhatsApp.
- Comme la réécriture pointe vers le Pi, le backend doit être déployé (pull + rebuild)
  avant le front.
