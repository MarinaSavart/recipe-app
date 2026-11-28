"""
Public share previews of recipes. Link-preview bots (WhatsApp, Messenger...) are sent
here by a Vercel rewrite: they don't run the React app, so they need Open Graph tags
in plain HTML. Exposes only what the public recipe page already shows.
"""
import json
from html import escape

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse, HTMLResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models.recipe import Recipe
from app.services import recipe as recipe_service
from app.services import share_preview
from app.services.share_preview import PREVIEW_SIZE

router = APIRouter(prefix="/share", tags=["share"])

SITE_NAME = "Mise en Bouche"


@router.get("/recipes/{recipe_id}", response_class=HTMLResponse)
async def share_recipe_page(recipe_id: int, db: AsyncSession = Depends(get_db)) -> HTMLResponse:
    """Minimal HTML page carrying a recipe's link-preview tags, redirecting humans to the app."""
    recipe = await recipe_service.get_or_404(recipe_id, db)
    # The image itself is generated on its own request, so this page stays fast
    image_url = (
        f"{settings.PUBLIC_API_URL}/share/recipes/{recipe.id}/image.jpg"
        if share_preview.local_photo_path(recipe) is not None
        else None
    )
    return HTMLResponse(render_share_page(recipe, image_url))


@router.get("/recipes/{recipe_id}/image.jpg", response_class=FileResponse)
async def share_recipe_image(recipe_id: int, db: AsyncSession = Depends(get_db)) -> FileResponse:
    """Light preview image of a recipe's photo (1200×630 JPEG)."""
    recipe = await recipe_service.get_or_404(recipe_id, db)
    path = await share_preview.get_preview_image(recipe)
    if path is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Aucune image d'aperçu")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=86400"})


def render_share_page(recipe: Recipe, image_url: str | None) -> str:
    """Builds the preview page: Open Graph / Twitter tags, plus a redirect to the recipe in the app."""
    page_url = f"{settings.FRONTEND_URL}/recipes/{recipe.id}"
    meta = {
        "og:type": "article",
        "og:site_name": SITE_NAME,
        "og:title": recipe.title,
        "og:description": share_preview.build_preview_description(recipe),
        "og:url": page_url,
    }
    if image_url:
        meta |= {
            "og:image": image_url,
            "og:image:width": str(PREVIEW_SIZE[0]),
            "og:image:height": str(PREVIEW_SIZE[1]),
            "og:image:type": "image/jpeg",
        }
    tags = "\n".join(
        f'    <meta property="{name}" content="{escape(value, quote=True)}">' for name, value in meta.items()
    )
    card = "summary_large_image" if image_url else "summary"
    title = escape(recipe.title, quote=True)
    # ?view=app is excluded from the Vercel bot rewrite: a human whose user-agent looks
    # like a bot (e.g. an in-app browser) lands on the app instead of looping back here.
    # Redirected with JS, not a meta refresh: crawlers follow meta refreshes (to a page
    # without these tags) but don't run scripts
    app_url = f"{page_url}?view=app"
    url = escape(app_url, quote=True)
    script_url = json.dumps(app_url).replace("<", "\\u003c")
    return f"""<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8">
    <title>{title} · {SITE_NAME}</title>
    <meta name="description" content="{escape(meta["og:description"], quote=True)}">
{tags}
    <meta name="twitter:card" content="{card}">
    <script>location.replace({script_url})</script>
  </head>
  <body>
    <p><a href="{url}">{title}</a></p>
  </body>
</html>
"""
