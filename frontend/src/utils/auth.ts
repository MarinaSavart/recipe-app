import { matchPath } from 'react-router-dom'

/**
 * Page to go to after logging in / registering: the one requested before being
 * sent to /login (router state `{ from }`), else the home page.
 * Only app-internal paths are accepted.
 */
export function redirectAfterAuth(state: unknown): string {
  if (typeof state === 'object' && state !== null && 'from' in state) {
    const { from } = state
    if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) return from
  }
  return '/'
}

/** True for a recipe detail page (/recipes/42), which anyone can view without logging in. */
export function isPublicRecipePath(pathname: string): boolean {
  const match = matchPath('/recipes/:id', pathname)
  return match !== null && /^\d+$/.test(match.params.id ?? '')
}
