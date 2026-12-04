import { createClient } from '@supabase/supabase-js';

const env = import.meta.env;

// Une URL Supabase réelle, pas la valeur d'exemple de .env.example
const urlValide = (url: string | undefined): url is string =>
  Boolean(url) &&
  /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/i.test(url!.trim()) &&
  !url!.includes('votre-projet') &&
  !url!.includes('VOTRE_PROJET');

// Couples (URL, clé publique) par ordre de priorité :
// 1. VITE_SUPABASE_* (configuration manuelle) ;
// 2. NEXT_PUBLIC_SUPABASE_* (ajoutées automatiquement par l'intégration Vercel ↔ Supabase).
const candidats: Array<[string | undefined, string | undefined]> = [
  [env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY],
  [env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY],
];

const choisi = candidats.find(([url, cle]) => urlValide(url) && Boolean(cle?.trim()));

const supabaseUrl = choisi?.[0]?.trim() ?? '';
const supabaseAnonKey = choisi?.[1]?.trim() ?? '';

export const isSupabaseConfigured = Boolean(choisi);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;
