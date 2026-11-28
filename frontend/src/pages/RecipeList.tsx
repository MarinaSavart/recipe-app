import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import RecipeCard from '../components/RecipeCard'
import { useAuth } from '../context/AuthContext'
import { getRecipes } from '../services/api'
import type { RecipeSearchItem } from '../types/recipe'
import { CATEGORIES, type CategoryKey } from '../utils/categories'
import { searchRecipesByTitleOrIngredient } from '../utils/recipeSearch'

interface RecipeListProps {
  /** Called with the number of recipes loaded (absent for logged-out visitors) */
  onCountChange?: (count: number) => void
  /** Called with +1 / -1 when a recipe is liked / unliked (absent for logged-out visitors) */
  onFavoritesChange?: (delta: number) => void
}

/**
 * Displays all recipes visible to the current user as a grid of cards,
 * searchable by title or ingredient and filterable by category.
 */
export default function RecipeList({ onCountChange, onFavoritesChange }: RecipeListProps) {
  const [recipes, setRecipes] = useState<RecipeSearchItem[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activeCategory, setActiveCategory] = useState<CategoryKey | null>(null)
  const navigate = useNavigate()
  // Logged-out visitors can browse and search, but not like or import
  const { user } = useAuth()

  useEffect(() => {
    getRecipes(activeCategory ?? undefined)
      .then((data) => {
        setRecipes(data)
        onCountChange?.(data.length)
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [activeCategory])

  const results = searchRecipesByTitleOrIngredient(recipes, query)
  const searching = query.trim() !== ''

  /** Switches the category filter, showing the loader until the new list arrives. */
  function handleCategoryChange(category: CategoryKey | null) {
    if (category === activeCategory) return
    setLoading(true)
    setActiveCategory(category)
  }

  /** Toggles a recipe's liked state in the local list and updates the favorites count. */
  function handleLikeToggle(id: number) {
    const target = recipes.find(r => r.id === id)
    if (target) onFavoritesChange?.(target.isLiked ? -1 : 1)
    setRecipes(prev => prev.map(r => r.id === id ? { ...r, isLiked: !r.isLiked } : r))
  }

  return (
    <>
      <div className="page-header">
        <h1 className="page-header__title">Toutes les <em>recettes</em></h1>
        <p className="page-header__sub">
          {user
            ? "Toutes tes recettes importées depuis n'importe quelle plateforme !"
            : 'Des recettes importées depuis Instagram, TikTok, YouTube et le web.'}
        </p>
      </div>

      <div className="recipe-search">
        <input
          className="recipe-search__input"
          type="search"
          placeholder="🔍 Recette ou ingrédient…"
          value={query}
          onChange={e => setQuery(e.target.value)}
          aria-label="Rechercher une recette par nom ou par ingrédient"
        />
        {searching && !loading && (
          <p className="recipe-search__count">
            {results.length} recette{results.length > 1 ? 's' : ''} pour « {query.trim()} »
          </p>
        )}
      </div>

      <div className="category-filters">
        <button
          className={`category-filters__btn ${activeCategory === null ? 'category-filters__btn--active' : ''}`}
          onClick={() => handleCategoryChange(null)}
        >
          Toutes
        </button>
        {CATEGORIES.map((c) => (
          <button
            key={c.key}
            className={`category-filters__btn ${activeCategory === c.key ? 'category-filters__btn--active' : ''}`}
            onClick={() => handleCategoryChange(c.key)}
          >
            {c.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="empty">
          <div className="empty__icon">⏳</div>
          <div className="empty__title">Chargement…</div>
        </div>
      ) : error ? (
        <div className="empty">
          <div className="empty__icon">⚠️</div>
          <div className="empty__title">Erreur</div>
          <div className="empty__sub">{error}</div>
        </div>
      ) : (
        <div className="recipes-grid">
          {recipes.length === 0 ? (
            <div className="empty">
              <div className="empty__icon">🍳</div>
              <div className="empty__title">Aucune recette pour l'instant</div>
              {user && (
                <div className="empty__sub">
                  <button
                    className="btn-ghost empty__cta"
                    onClick={() => navigate('/import')}
                  >
                    ⚡ Importer ma première recette
                  </button>
                </div>
              )}
            </div>
          ) : results.length === 0 ? (
            <div className="empty">
              <div className="empty__icon">🔍</div>
              <div className="empty__title">Aucune recette ne correspond à « {query.trim()} »</div>
              <div className="empty__sub">Essaie un autre nom ou un autre ingrédient.</div>
            </div>
          ) : (
            results.map(({ recipe, matchedIngredients }) => (
              <RecipeCard
                key={recipe.id}
                recipe={recipe}
                isLiked={recipe.isLiked}
                onLikeToggle={user ? handleLikeToggle : undefined}
                matchedIngredients={matchedIngredients}
              />
            ))
          )}
        </div>
      )}
    </>
  )
}