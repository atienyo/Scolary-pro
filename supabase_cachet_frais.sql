-- ==========================================================
-- MISE À JOUR : cachet officiel et tarifs des frais optionnels
-- À exécuter une fois dans le SQL Editor de Supabase, après supabase_multi_ecoles.sql.
-- Sans risque si les colonnes existent déjà.
-- ==========================================================

-- URL de l'image du cachet imprimée sur les reçus
ALTER TABLE school_config ADD COLUMN IF NOT EXISTS "stampUrl" TEXT;

-- Tarifs annuels des frais optionnels : {"uniform": 25000, "canteen": 90000, "transport": 75000}
-- NULL = tarifs par défaut de l'application
ALTER TABLE school_config ADD COLUMN IF NOT EXISTS "optionalFeeAmounts" JSONB;
