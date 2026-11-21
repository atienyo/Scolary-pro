import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { OnlinePaymentStatus } from '../types';

// Les fonctions /api ne tournent pas sous `npm run dev` (Vite seul) : il faut `npx vercel dev`
const API_UNAVAILABLE = "API de paiement injoignable. En local, lancez l'application avec « npx vercel dev ».";

async function readJson(res: Response): Promise<any | null> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return null;
  return res.json().catch(() => null);
}

export const monerooService = {
  // Le serveur écrit la quittance dans Supabase : pas de paiement en ligne en mode local
  isAvailable: () => isSupabaseConfigured,

  async createCheckout(params: {
    studentId: string;
    amount: number;
    installmentTarget: string;
    customerEmail: string;
    customerPhone?: string;
  }): Promise<{ ok: true; reference: string; checkoutUrl: string } | { ok: false; error: string }> {
    if (!supabase) return { ok: false, error: 'Supabase doit être configuré pour le paiement en ligne.' };

    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      return { ok: false, error: 'Connectez-vous avec un compte Supabase (le mode démo ne peut pas créer de lien de paiement).' };
    }

    try {
      const res = await fetch('/api/moneroo/initialize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(params),
      });
      const data = await readJson(res);
      if (!data) return { ok: false, error: API_UNAVAILABLE };
      if (!res.ok) return { ok: false, error: data.error || `Erreur serveur (${res.status})` };
      return { ok: true, reference: data.reference, checkoutUrl: data.checkoutUrl };
    } catch {
      return { ok: false, error: API_UNAVAILABLE };
    }
  },

  async getStatus(reference: string): Promise<OnlinePaymentStatus | null> {
    try {
      const res = await fetch(`/api/moneroo/status?ref=${encodeURIComponent(reference)}`, { cache: 'no-store' });
      if (!res.ok) return null;
      return (await readJson(res)) as OnlinePaymentStatus | null;
    } catch {
      return null;
    }
  }
};
