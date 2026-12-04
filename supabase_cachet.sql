-- ==========================================================
-- MISE À JOUR : cachet officiel de l'établissement
-- À exécuter une fois dans le SQL Editor de Supabase, après supabase_multi_ecoles.sql.
-- Sans risque si la colonne existe déjà.
-- ==========================================================

-- URL de l'image du cachet imprimée sur les reçus
ALTER TABLE school_config ADD COLUMN IF NOT EXISTS "stampUrl" TEXT;
