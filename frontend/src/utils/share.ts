export type ShareOutcome = 'shared' | 'copied' | 'cancelled'

/** Public link to a recipe — without ?portions, friends start from the recipe's own servings. */
export function buildRecipeShareUrl(origin: string, recipeId: number): string {
  return `${origin}/recipes/${recipeId}`
}

/**
 * Shares a link through the device's share sheet (phones: WhatsApp, Messages...),
 * or copies it to the clipboard where there's none (desktop browsers).
 * Closing the share sheet isn't an error: it resolves to 'cancelled'.
 */
export async function shareRecipe(title: string, url: string): Promise<ShareOutcome> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, url })
      return 'shared'
    } catch (e: unknown) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
      throw e
    }
  }
  await navigator.clipboard.writeText(url)
  return 'copied'
}

const URL_PATTERN = /https?:\/\/[^\s"'<>]+/

/**
 * Extracts the link shared to the app (Web Share Target or an iOS Shortcut).
 * Apps don't agree on where they put it: Instagram and TikTok often send it
 * inside `text` with a caption around it, so each field is searched in turn.
 */
export function extractSharedUrl(params: URLSearchParams): string {
  for (const key of ['url', 'text', 'title']) {
    const match = params.get(key)?.match(URL_PATTERN)
    if (match) return match[0]
  }
  return ''
}
