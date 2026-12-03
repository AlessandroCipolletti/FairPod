import { useEffect, useState } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Gate } from './components/Gate'
import { me } from './lib/api'
import { EpisodePage } from './pages/EpisodePage'
import { HomePage } from './pages/HomePage'

function routerBasename(): string | undefined {
  const raw = import.meta.env.BASE_URL || '/'
  if (raw === '/') return undefined
  return raw.replace(/\/$/, '')
}

export function App() {
  const [auth, setAuth] = useState<'loading' | 'in' | 'out'>('loading')

  useEffect(() => {
    me()
      .then(() => setAuth('in'))
      .catch(() => setAuth('out'))
  }, [])

  if (auth === 'loading') {
    return (
      <main className="gate">
        <p className="muted">Loading…</p>
      </main>
    )
  }

  if (auth === 'out') {
    return <Gate onSuccess={() => setAuth('in')} />
  }

  return (
    <BrowserRouter basename={routerBasename()}>
      <Routes>
        <Route path="/" element={<HomePage onLock={() => setAuth('out')} />} />
        <Route path="/episodes/:id" element={<EpisodePage />} />
        <Route path="*" element={<HomePage onLock={() => setAuth('out')} />} />
      </Routes>
    </BrowserRouter>
  )
}
