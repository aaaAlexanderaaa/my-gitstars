import { useEffect, useState } from 'react'
import { AlertTriangle, Github, Moon, Sun } from 'lucide-react'
import { apiGet } from '@/lib/api'
import { applyTheme, getInitialTheme, type ThemeMode } from '@/lib/theme'
import type { User } from '@/lib/types'

const ERROR_MESSAGES: Record<string, string> = {
  auth_failed: 'GitHub sign-in was cancelled or denied. Please try again.',
  session_error: 'Could not establish a session cookie. Check APP_URL and cookie settings.',
}

export function LoginPage() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme)
  const [checking, setChecking] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const errCode = params.get('error')
    if (errCode) {
      setAuthError(ERROR_MESSAGES[errCode] || `Sign-in error: ${errCode}`)
    }

    let cancelled = false
    apiGet<User>('/auth/user')
      .then((user) => {
        if (!cancelled && user?.id) {
          window.location.replace('/dashboard/')
        }
      })
      .catch(() => {
        // Unauthenticated — stay on login page.
      })
      .finally(() => {
        if (!cancelled) setChecking(false)
      })
    return () => { cancelled = true }
  }, [])

  function toggleTheme() {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    applyTheme(next)
  }

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: 20,
        backgroundColor: 'var(--bg-canvas)',
        backgroundImage: 'var(--bg-canvas-glow)',
      }}
    >
      <div style={{ position: 'fixed', top: 16, right: 16 }}>
        <button
          type="button"
          className="btn ghost icon-only"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>

      <main
        style={{
          width: 'min(420px, 100%)',
          background: 'var(--bg-surface)',
          border: '1px solid var(--hairline)',
          borderRadius: 16,
          boxShadow: 'var(--shadow-card-hover)',
          padding: '32px 28px',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="brand-mark" style={{ width: 32, height: 32, fontSize: 16 }} aria-hidden="true">★</span>
          <div>
            <h1 style={{ margin: 0, fontSize: 19, fontWeight: 600, letterSpacing: '-0.015em' }}>
              my-gitstars
            </h1>
            <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--ink-muted)' }}>
              Self-hosted GitHub stars &amp; release tracker
            </p>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
          Organize your GitHub stars with custom tags, boolean search, and private notes, and monitor upstream open-source releases across a 7-day supply-chain cooldown window.
        </p>

        {authError && (
          <div className="cooldown-callout risk" style={{ marginBottom: 0 }} role="alert">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <AlertTriangle size={15} style={{ flexShrink: 0 }} />
              {authError}
            </span>
          </div>
        )}

        <a
          href="/auth/github"
          className="btn primary"
          style={{ height: 40, fontSize: 14, textDecoration: 'none' }}
          aria-busy={checking}
        >
          <Github size={16} />
          {checking ? 'Checking session...' : 'Continue with GitHub'}
        </a>
      </main>
    </div>
  )
}
