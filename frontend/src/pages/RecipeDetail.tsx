import { useEffect, useState } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import MacroBox from '../components/MacroBox'
import { useAuth } from '../context/AuthContext'
import { useConfirm } from '../hooks/useConfirm'
import { useWakeLock } from '../hooks/useWakeLock'
import { getRecipe, deleteRecipe, likeRecipe, unlikeRecipe } from '../services/api'
import type { Recipe } from '../types/recipe'
import { formatQty, groupIngredientsBySection, parsePortionsParam, resolveMediaUrl } from '../utils/recipeDisplay'
import { formatSourceAuthor, getPlatformLabel, sourceLinkLabel } from '../utils/platforms'
import { buildRecipeShareUrl, shareRecipe } from '../utils/share'

/** Short-lived feedback on the share button, on desktop where the link is copied */
type ShareFeedback = 'idle' | 'copied' | 'failed'

const SHARE_LABELS: Record<ShareFeedback, string> = {
  idle: '🔗 Partager',
  copied: '✅ Lien copié',
  failed: '⚠️ Copie impossible',
}

interface RecipeDetailProps {
  /** Called with +1 / -1 when the recipe is liked / unliked (absent for logged-out visitors) */
  onFavoritesChange?: (delta: number) => void
}

/** Full recipe view: details, macros, portions selector, ingredients, steps, and actions. */
export default function RecipeDetail({ onFavoritesChange }: RecipeDetailProps) {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  // Logged-out visitors can read the recipe, but not edit, delete or like it
  const { user } = useAuth()
  const [recipe, setRecipe] = useState<Recipe | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const { confirm, dialog } = useConfirm()
  // Cooking from the phone: the screen mustn't go to sleep while the recipe is open
  useWakeLock()
  const [deleting, setDeleting] = useState(false)
  const [portions, setPortions] = useState<number>(1)
  const [shareFeedback, setShareFeedback] = useState<ShareFeedback>('idle')
  // Opened from a menu: start with the portions the menu plans to cook (?portions=3)
  const [searchParams] = useSearchParams()
  const linkedPortions = parsePortionsParam(searchParams.get('portions'))

  useEffect(() => {
    if (!id) return
    getRecipe(Number(id))
      .then((data) => {
        setRecipe(data)
        setPortions(linkedPortions ?? data.servings ?? 1)
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [id, linkedPortions])

  /** Toggles the like state optimistically, reverting it on request failure. */
  function handleLikeToggle() {
    if (!recipe) return
    const wasLiked = recipe.isLiked
    const recipeId = recipe.id

    setRecipe(prev => prev
      ? { ...prev, isLiked: !wasLiked, likesCount: prev.likesCount + (wasLiked ? -1 : 1) }
      : prev
    )
    onFavoritesChange?.(wasLiked ? -1 : 1)

    const request = wasLiked ? unlikeRecipe(recipeId) : likeRecipe(recipeId)
    request.catch(() => {
      onFavoritesChange?.(wasLiked ? 1 : -1)
      setRecipe(prev => prev
        ? { ...prev, isLiked: wasLiked, likesCount: prev.likesCount + (wasLiked ? 1 : -1) }
        : prev
      )
    })
  }

  /** Opens the phone's share sheet, or copies the link on desktop and says so briefly. */
  async function handleShare() {
    if (!recipe) return
    let feedback: ShareFeedback = 'idle'
    try {
      const outcome = await shareRecipe(recipe.title, buildRecipeShareUrl(window.location.origin, recipe.id))
      if (outcome === 'copied') feedback = 'copied'
    } catch {
      feedback = 'failed'
    }
    if (feedback === 'idle') return
    setShareFeedback(feedback)
    setTimeout(() => setShareFeedback('idle'), 2000)
  }

  /** Confirms and deletes the recipe, then navigates back to the recipe list. */
  async function handleDelete() {
    if (!recipe) return
    const confirmed = await confirm({
      title: `Supprimer "${recipe.title}" ?`,
      message: 'Cette action est définitive.',
      confirmLabel: 'Supprimer',
      danger: true,
    })
    if (!confirmed) return
    setDeleting(true)
    try {
      await deleteRecipe(recipe.id)
      navigate('/')
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Erreur inconnue')
      setDeleting(false)
    }
  }

  if (loading) return (
    <div className="empty">
      <div className="empty__icon">⏳</div>
      <div className="empty__title">Chargement…</div>
    </div>
  )

  if (error) return (
    <div className="empty">
      <div className="empty__icon">⚠️</div>
      <div className="empty__title">Erreur</div>
      <div className="empty__sub">{error}</div>
    </div>
  )

  if (!recipe) return null

  const totalTime = (recipe.prep_time_minutes ?? 0) + (recipe.cook_time_minutes ?? 0)
  // Only the author can edit or delete the recipe (the backend enforces it too)
  const isAuthor = user !== null && user.id === recipe.user_id
  
  return (
    <div className="detail">

      {/* Back */}
      {user && (
        <button className="detail__back" onClick={() => navigate('/')}>
          ← Retour aux recettes
        </button>
      )}

      {/* Thumbnail */}
      {recipe.thumbnail_url ? (
        <img
          className="detail__thumb"
          src={resolveMediaUrl(recipe.thumbnail_url)}
          alt={recipe.title}
        />
      ) : (
        <div className="detail__thumb--placeholder">🍽️</div>
      )}

      {/* Header */}
      {recipe.source_platform && (
        <div className="detail__platform">{getPlatformLabel(recipe.source_platform)}</div>
      )}
      <h1 className="detail__title">{recipe.title}</h1>
      {recipe.source_author && (
        <div className="detail__author">{formatSourceAuthor(recipe.source_author, recipe.source_platform)}</div>
      )}
      {recipe.source_url &&
       (recipe.source_url.startsWith('http://') || recipe.source_url.startsWith('https://')) && (
        <a className="detail__source" href={recipe.source_url} target="_blank" rel="noreferrer">
          ↗ {sourceLinkLabel(recipe.source_platform)}
        </a>
      )}

      {/* Actions — sharing is open to everyone, the rest to logged-in users */}
      <div className="detail__actions">
        <button className="btn-ghost" onClick={handleShare}>
          {SHARE_LABELS[shareFeedback]}
        </button>
        {user && (
          <>
            {isAuthor && (
              <>
                <button
                  className="btn-ghost"
                  onClick={() => navigate(`/recipes/${recipe.id}/edit`)}
                >
                  ✏️ Modifier
                </button>
                <button
                  className="btn-ghost btn-ghost--danger"
                  onClick={handleDelete}
                  disabled={deleting}
                >
                  {deleting ? '⏳ Suppression…' : '🗑 Supprimer'}
                </button>
              </>
            )}
            <button
              className="btn-ghost"
              onClick={handleLikeToggle}
            >
              {recipe.isLiked ? '❤️ Retirer des favoris' : '🤍 Ajouter aux favoris'}
            </button>
          </>
        )}
      </div>

      {/* Macros */}
      {(recipe.calories || recipe.proteins_g || recipe.carbs_g || recipe.fats_g) && (
        <div className="detail__section">
          <div className="detail__section-title">Macros par portion</div>
          <div className="detail__macros">
            {recipe.calories && <MacroBox value={Math.ceil(recipe.calories)} label="kcal" />}
            {recipe.proteins_g && <MacroBox value={Math.ceil(recipe.proteins_g)} label="Prot." unit="g" />}
            {recipe.carbs_g && <MacroBox value={Math.ceil(recipe.carbs_g)} label="Gluc." unit="g" />}
            {recipe.fats_g && <MacroBox value={Math.ceil(recipe.fats_g)} label="Lip." unit="g" />}
          </div>
        </div>
      )}

    {/* Portions selector */}
    {recipe.servings && (
      <div className="detail__section">
        <div className="detail__section-title">Portion{portions > 1 ? 's' : ''}</div>
        <div className="portions-selector">
          <button
            className="portions-selector__btn"
            onClick={() => setPortions(p => Math.max(1, p - 1))}
          >
            -
          </button>
          <span className="portions-selector__value">{portions}</span>
          <button
            className="portions-selector__btn"
            onClick={() => setPortions(p => p + 1)}
          >
            +
          </button>
          {portions !== recipe.servings && (
            <button
              className="portions-selector__reset"
              onClick={() => setPortions(recipe.servings!)}
            >
              Réinitialiser
            </button>
          )}
        </div>
      </div>
    )}

    {/* Time info */}
    {totalTime > 0 && (
      <div className="detail__section">
        <div className="detail__section-title">Infos</div>
        <div className="recipe-card__macros">
          {recipe.prep_time_minutes  && <span className="macro-pill">Prép. <strong>{recipe.prep_time_minutes} min</strong></span>}
          {recipe.cook_time_minutes  && <span className="macro-pill">Cuisson <strong>{recipe.cook_time_minutes} min</strong></span>}
          {totalTime > 0             && <span className="macro-pill">Total <strong>{totalTime} min</strong></span>}
        </div>
      </div>
    )}

      {/* Ingredients */}
      {recipe.ingredients.length > 0 && (
        <div className="detail__section">
          <div className="detail__section-title">Ingrédients</div>
          {groupIngredientsBySection(recipe.ingredients).map((section) => (
            <div key={section.key} className="ingredient-group">
              {section.title && (
                <h3 className="ingredient-group__title">
                  {section.title}
                  <span className="ingredient-group__count">{section.ingredients.length}</span>
                </h3>
              )}
              {section.ingredients.map((ing) => (
                <div key={ing.id} className="ingredient-row">
                  <span className="ingredient-row__name">{ing.name}</span>
                  {(ing.quantity || ing.unit) && (
                    <span className="ingredient-row__qty">
                      {[formatQty(ing.quantity, portions, recipe.servings ?? 1), ing.unit].filter(Boolean).join(' ')}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Steps */}
      {recipe.steps.length > 0 && (
        <div className="detail__section">
          <div className="detail__section-title">Préparation</div>
          {recipe.steps.map((step, i) => (
            <div key={step.id} className="step-row">
              <div className="step-row__num">{i + 1}</div>
              <div>
                <div className="step-row__content">{step.content}</div>
                {step.duration_minutes && (
                  <div className="step-row__duration">⏱ {step.duration_minutes} min</div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {dialog}
    </div>
  )
}