from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import engine, Base
from app.models import recipe as recipe_models  # noqa: F401
from app.routers.recipes import router as recipes_router

from app.routers.auth import router as auth_router
from app.models import user as user_models  # noqa: F401
from app.models import menu as menu_models  # noqa: F401
from app.routers.menus import router as menus_router
from app.routers.users import router as users_router
from app.routers.ciqual import router as ciqual_router
from app.routers.share import router as share_router

@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Code executed on server startup and shutdown.
    Creates the SQL tables if they don't exist yet.
    """
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield
    # cleanup on shutdown could be added here (closing connections, etc.)


app = FastAPI(
    title="Recipe App API",
    version="0.1.0",
    lifespan=lifespan,
)

# ── CORS ───────────────────────────────────────────────────────────────────────
# Allowed origins come from ALLOWED_ORIGINS / ALLOWED_ORIGIN_REGEX in .env
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in settings.ALLOWED_ORIGINS.split(",") if origin.strip()],
    allow_origin_regex=settings.ALLOWED_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Serves uploaded images at /uploads/file-name.jpg
app.mount("/uploads", StaticFiles(directory="uploads"), name="uploads")

# ── Routers ────────────────────────────────────────────────────────────────────
app.include_router(recipes_router)
app.include_router(auth_router)
app.include_router(menus_router)
app.include_router(users_router)
app.include_router(ciqual_router)
app.include_router(share_router)

# ── Health check ───────────────────────────────────────────────────────────────
@app.get("/health")
async def health():
    """Simple endpoint to check that the server is running."""
    return {"status": "ok"}