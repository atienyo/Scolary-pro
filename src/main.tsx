import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { PaymentReturnView } from './components/PaymentReturnView'

// Page publique de retour Moneroo : rendue seule (parent non connecté, aucune donnée de l'école chargée)
const isPaymentReturn = window.location.pathname.startsWith('/paiement/retour')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPaymentReturn ? <PaymentReturnView /> : <App />}
  </StrictMode>,
)
