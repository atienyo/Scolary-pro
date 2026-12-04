import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // NEXT_PUBLIC_SUPABASE_* : variables publiques créées par l'intégration
  // Vercel ↔ Supabase (URL et clé anon/publishable, jamais de clé secrète).
  envPrefix: ['VITE_', 'NEXT_PUBLIC_SUPABASE_'],
})
