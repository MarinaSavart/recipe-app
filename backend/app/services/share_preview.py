"""
Share previews: the light image shown in link previews (WhatsApp, Messenger...)
and the short text that goes with it.
"""
import asyncio
import logging
import uuid
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from app.models.recipe import Recipe
from app.services.storage import UPLOADS_DIR

logger = logging.getLogger(__name__)

PREVIEWS_DIR = UPLOADS_DIR / "previews"

# Open Graph's recommended size for a large link preview
PREVIEW_SIZE = (1200, 630)
PREVIEW_JPEG_QUALITY = 80
# Decoded size cap before cropping: keeps memory low on the Raspberry Pi
DECODE_MAX_SIZE = (2400, 2400)

# A 5 MB upload can still be a huge image in pixels: images over 25 Mpx are refused
# before being decoded (opening an image only reads its header)
MAX_SOURCE_PIXELS = 25_000_000
# Bots fetch previews in bursts: at most 2 images decoded at once
_render_slots = asyncio.Semaphore(2)

MAX_DESCRIPTION_LENGTH = 160
DEFAULT_DESCRIPTION = "Une recette Mise en Bouche"


def local_photo_path(recipe: Recipe) -> Path | None:
    """
    Returns the path of the recipe's photo stored in /uploads, or None when it has
    no photo, a remote one, or one missing from disk.
    thumbnail_url can come from the client, so the path must stay inside /uploads.
    """
    url = recipe.thumbnail_url
    if not url or not url.startswith("/uploads/"):
        return None

    path = Path(url.lstrip("/"))
    uploads_root = UPLOADS_DIR.resolve()
    resolved = path.resolve()
    if uploads_root not in resolved.parents or PREVIEWS_DIR.resolve() in resolved.parents:
        return None
    return path if path.is_file() else None


async def get_preview_image(recipe: Recipe) -> Path | None:
    """
    Returns the recipe's preview JPEG, generating it on first request.
    The photo's own name is part of the file name, so a new photo gets a new preview.
    Returns None when the recipe has no usable local photo.
    """
    source = local_photo_path(recipe)
    if source is None:
        return None

    target = PREVIEWS_DIR / f"{recipe.id}-{source.stem}.jpg"
    if target.is_file():
        return target

    try:
        async with _render_slots:
            if not target.is_file():  # rendered by a concurrent request meanwhile
                await asyncio.to_thread(_render_preview, source, target)
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError):
        logger.warning("Preview generation failed for recipe %s", recipe.id, exc_info=True)
        return None
    return target


def _render_preview(source: Path, target: Path) -> None:
    """Crops/resizes the photo to the preview size and saves it as a light JPEG."""
    with Image.open(source) as original:
        if original.width * original.height > MAX_SOURCE_PIXELS:
            raise ValueError(f"Image too large for a preview: {original.width}x{original.height}")
        # JPEG: decode directly at reduced scale instead of full resolution (no-op otherwise)
        original.draft("RGB", DECODE_MAX_SIZE)
        image = ImageOps.exif_transpose(original)
        image.thumbnail(DECODE_MAX_SIZE)
        if "A" in image.getbands() or "transparency" in image.info:
            # Transparent PNG/WebP: flatten on white, JPEG has no alpha channel
            rgba = image.convert("RGBA")
            background = Image.new("RGB", rgba.size, (255, 255, 255))
            background.paste(rgba, mask=rgba.getchannel("A"))
            image = background
        elif image.mode != "RGB":
            image = image.convert("RGB")
        preview = ImageOps.fit(image, PREVIEW_SIZE, Image.Resampling.LANCZOS)

    PREVIEWS_DIR.mkdir(parents=True, exist_ok=True)
    # Written aside then moved, so a concurrent request never serves a half-written file
    temporary = target.with_name(f"{target.stem}.{uuid.uuid4().hex}.tmp")
    try:
        preview.save(temporary, "JPEG", quality=PREVIEW_JPEG_QUALITY, optimize=True, progressive=True)
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)


def build_preview_description(recipe: Recipe) -> str:
    """
    Text under the title in a link preview: the recipe's description (shortened),
    else a summary like "4 portions · 45 min".
    """
    description = " ".join((recipe.description or "").split())
    if description:
        if len(description) <= MAX_DESCRIPTION_LENGTH:
            return description
        return description[: MAX_DESCRIPTION_LENGTH - 1].rstrip() + "…"

    parts: list[str] = []
    if recipe.servings:
        parts.append(f"{recipe.servings} portion{'s' if recipe.servings > 1 else ''}")
    total_time = (recipe.prep_time_minutes or 0) + (recipe.cook_time_minutes or 0)
    if total_time > 0:
        parts.append(f"{total_time} min")
    return " · ".join(parts) or DEFAULT_DESCRIPTION
