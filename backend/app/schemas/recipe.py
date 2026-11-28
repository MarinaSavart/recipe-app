from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field, HttpUrl, field_validator

from app.schemas.ciqual import CiqualFoodOut


# ── Import ─────────────────────────────────────────────────────────────────────

class ImportRequest(BaseModel):
    url: HttpUrl
    category: Optional[str] = None


class ImportManualRequest(BaseModel):
    description: str
    source_url: Optional[HttpUrl] = None
    category: Optional[str] = None


# ── Ingredient ─────────────────────────────────────────────────────────────────

class IngredientBase(BaseModel):
    name: str
    quantity: Optional[str] = None  # always a string: "600", "1/2"
    unit: Optional[str] = None      # "g", "ml", "tbsp"...
    notes: Optional[str] = None     # "low-fat", "grated"...
    position: int = 0

class IngredientCreate(IngredientBase):
    # Ciqual food chosen by the user in the edit form; when sent, it's authoritative
    # (null = unlinked). When omitted, the existing link is kept.
    ciqual_code: Optional[int] = None

class IngredientOut(IngredientBase):
    id: int
    ciqual_food: Optional[CiqualFoodOut] = None  # linked Ciqual food, if any
    model_config = {"from_attributes": True}  # allows reading from a SQLAlchemy object


# ── Step ───────────────────────────────────────────────────────────────────────

class StepBase(BaseModel):
    content: str
    position: int
    duration_minutes: Optional[int] = None

class StepCreate(StepBase):
    pass

class StepOut(StepBase):
    id: int
    model_config = {"from_attributes": True}


# ── Recipe ─────────────────────────────────────────────────────────────────────

def normalize_title(title: str) -> str:
    """First letter uppercase, the rest lowercase: "PÂTES carbo" → "Pâtes carbo"."""
    return title.strip().capitalize()

class RecipeBase(BaseModel):
    title: str
    description: Optional[str] = None
    source_url: Optional[HttpUrl] = None
    source_platform: Optional[str] = None
    source_author: Optional[str] = None
    thumbnail_url: Optional[str] = None
    category: str | None = None
    servings: Optional[int] = None
    prep_time_minutes: Optional[int] = None
    cook_time_minutes: Optional[int] = None
    calories: Optional[float] = None
    proteins_g: Optional[float] = None
    carbs_g: Optional[float] = None
    fats_g: Optional[float] = None

class RecipeCreate(RecipeBase):
    # used internally to create a recipe (after Claude parsing)
    ingredients: list[IngredientCreate] = []
    steps: list[StepCreate] = []
    raw_description: Optional[str] = None

    @field_validator("title")
    @classmethod
    def _normalize_title(cls, title: str) -> str:
        return normalize_title(title)

class RecipeOut(RecipeBase):
    # what the API returns — includes relationships and timestamps
    id: int
    user_id: int  # the author: lets the frontend show edit/delete to them only
    ingredients: list[IngredientOut] = []
    steps: list[StepOut] = []
    is_liked: bool
    likes_count: int
    created_at: datetime
    updated_at: datetime
    model_config = {"from_attributes": True}

class RecipeListItem(BaseModel):
    # lightweight version for the list view — no need to load ingredients/steps
    id: int
    title: str
    source_platform: Optional[str] = None
    source_author: Optional[str] = None
    thumbnail_url: Optional[str] = None
    category: str | None = None
    servings: Optional[int] = None
    calories: Optional[float] = None
    proteins_g: Optional[float] = None
    carbs_g: Optional[float] = None
    fats_g: Optional[float] = None
    is_liked: bool
    likes_count: int
    created_at: datetime
    model_config = {"from_attributes": True}

class RecipeSearchItem(RecipeListItem):
    # home page item: also the ingredient names, so the page can search by ingredient
    ingredient_names: list[str]

class RecipeFormCreate(BaseModel):
    # a recipe written by hand in the creation form (no source, no LLM parsing)
    title: str = Field(min_length=1, max_length=255)
    description: Optional[str] = None
    category: str | None = None
    servings: Optional[int] = None
    prep_time_minutes: Optional[int] = None
    cook_time_minutes: Optional[int] = None
    calories: Optional[float] = None
    proteins_g: Optional[float] = None
    carbs_g: Optional[float] = None
    fats_g: Optional[float] = None
    ingredients: list[IngredientCreate] = []
    steps: list[StepCreate] = []

    @field_validator("title")
    @classmethod
    def _normalize_title(cls, title: str) -> str:
        return normalize_title(title)

class RecipeUpdate(BaseModel):
    # all fields optional — only what's sent gets updated
    title: Optional[str] = None
    description: Optional[str] = None
    category: str | None = None
    servings: Optional[int] = None
    prep_time_minutes: Optional[int] = None
    cook_time_minutes: Optional[int] = None
    calories: Optional[float] = None
    proteins_g: Optional[float] = None
    carbs_g: Optional[float] = None
    fats_g: Optional[float] = None
    ingredients: Optional[list[IngredientCreate]] = None
    steps: Optional[list[StepCreate]] = None

    @field_validator("title")
    @classmethod
    def _normalize_title(cls, title: str | None) -> str | None:
        return normalize_title(title) if title is not None else None