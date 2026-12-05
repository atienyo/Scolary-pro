import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { PaymentReturnView } from './components/PaymentReturnView'

// Après une mise en ligne, un onglet resté ouvert peut demander un écran qui n'existe plus
// (les fichiers changent de nom) : on recharge la page une fois pour prendre la nouvelle version.
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('scolarpay_reload_at') || 0)
  if (Date.now() - last < 30_000) return // déjà rechargé il y a peu : on laisse l'erreur s'afficher
  event.preventDefault()
  sessionStorage.setItem('scolarpay_reload_at', String(Date.now()))
  window.location.reload()
})

// Page publique de retour Moneroo : rendue seule (parent non connecté, aucune donnée de l'école chargée)
const isPaymentReturn = window.location.pathname.startsWith('/paiement/retour')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPaymentReturn ? <PaymentReturnView /> : <App />}
  </StrictMode>,
)
