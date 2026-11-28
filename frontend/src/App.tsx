import { useState, useEffect } from 'react'
import type { ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import Navbar from './components/Navbar'
import RecipeList from './pages/RecipeList'
import RecipeDetail from './pages/RecipeDetail'
import RecipeImport from './pages/RecipeImport'
import RecipeEdit from './pages/RecipeEdit'
import FavoritesRecipes from './pages/FavoritesRecipes'
import Login from './pages/Login'
import Register from './pages/Register'
import Profile from './pages/Profile'
import MenuList from './pages/MenuList'
import MenuCreate from './pages/MenuCreate'
import MenuDetail from './pages/MenuDetail'
import MenuJoin from './pages/MenuJoin'
import { getLikedRecipes } from './services/api'
import { isPublicPath } from './utils/auth'

type Theme = 'dark' | 'light'

/**
 * Guards routes — redirects to /login when the user isn't logged in,
 * remembering the requested page (e.g. a menu invitation link) to come back to it.
 * The home page and recipe pages stay reachable for visitors, in a minimal public layout.
 */
function PrivateRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const location = useLocation()
  if (user) return <>{children}</>
  if (isPublicPath(location.pathname)) return <PublicLayout />
  return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
}

/** Layout for logged-out visitors: a top bar with a login button, the recipe list and recipe pages. */
function PublicLayout() {
  const navigate = useNavigate()
  const location = useLocation()

  // Visitors get the theme stored on this device (dark by default), like the main layout
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', localStorage.getItem('theme') ?? 'dark')
  }, [])

  return (
    <>
      <header className="public-header">
        <button className="public-header__logo" onClick={() => navigate('/')}>
          🍽️ Mise en <span>Bouche</span>
        </button>
        <button
          className="btn-primary btn-primary--sm"
          onClick={() => navigate('/login', { state: { from: location.pathname + location.search } })}
        >
          Se connecter
        </button>
      </header>
      <main className="main main--public">
        {/* Own routes, so that pages get their params (e.g. RecipeDetail's :id) */}
        <Routes>
          <Route path="/" element={<RecipeList />} />
          <Route path="/recipes/:id" element={<RecipeDetail />} />
        </Routes>
      </main>
    </>
  )
}

/** Main authenticated layout: navbar, mobile menu, theme toggle, and routed pages. */
function AppLayout() {
  const [recipeCount, setRecipeCount] = useState(0)
  const [favoritesCount, setFavoritesCount] = useState(0)
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [theme, setTheme] = useState<Theme>(() => {
    return (localStorage.getItem('theme') as Theme) ?? 'dark'
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('theme', theme)
  }, [theme])

  // The navbar shows the favorites count on every page, not only on /favorites
  useEffect(() => {
    getLikedRecipes()
      .then((recipes) => setFavoritesCount(recipes.length))
      .catch(console.error)
  }, [])

  /** Adjusts the navbar favorites count after a like (+1) or an unlike (-1). */
  function handleFavoritesChange(delta: number) {
    setFavoritesCount(c => Math.max(0, c + delta))
  }

  function handleToggle() {
    if (window.innerWidth <= 768) {
      setMobileOpen(o => !o)
    } else {
      setCollapsed(o => !o)
    }
  }

  return (
    <>
      {/* Mobile only: fixed top bar, so the menu button never covers the page content */}
      <header className="mobile-header">
        <button
          className="mobile-header__burger"
          onClick={() => setMobileOpen(o => !o)}
          aria-label={mobileOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
          aria-expanded={mobileOpen}
        >
          {mobileOpen ? '✕' : '☰'}
        </button>
        <span className="mobile-header__logo">
          🍽️ Mise en <span>Bouche</span>
        </span>
      </header>

      {mobileOpen && (
        <div
          className="navbar-overlay navbar-overlay--visible"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div className="layout">
        <Navbar
          recipeCount={recipeCount}
          favoritesCount={favoritesCount}
          collapsed={collapsed}
          onToggle={handleToggle}
          mobileOpen={mobileOpen}
          onNavigate={() => setMobileOpen(false)}
          theme={theme}
          onThemeToggle={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
        />
        <main className={`main ${collapsed ? 'main--collapsed' : ''}`}>
          <Routes>
            <Route path="/"                 element={<RecipeList onCountChange={setRecipeCount} onFavoritesChange={handleFavoritesChange} />} />
            <Route path="/recipes/:id"      element={<RecipeDetail onFavoritesChange={handleFavoritesChange} />} />
            <Route path="/recipes/new"      element={<RecipeEdit key="new" />} />
            <Route path="/recipes/:id/edit" element={<RecipeEdit key="edit" />} />
            <Route path="/import"           element={<RecipeImport />} />
            <Route path="/favorites"        element={<FavoritesRecipes onCountChange={setFavoritesCount} />} />
            <Route path="/profile"           element={<Profile />} />
            <Route path="/menus"            element={<MenuList />} />
            <Route path="/menus/create"     element={<MenuCreate />} />
            <Route path="/menus/:id"        element={<MenuDetail />} />
            <Route path="/menus/join/:token" element={<MenuJoin />} />
          </Routes>
        </main>
      </div>
    </>
  )
}

/** Application root: sets up routing between public pages and the private layout. */
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          {/* Public routes */}
          <Route path="/login"    element={<Login />} />
          <Route path="/register" element={<Register />} />

          {/* Protected routes */}
          <Route path="/*" element={
            <PrivateRoute>
              <AppLayout />
            </PrivateRoute>
          } />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
