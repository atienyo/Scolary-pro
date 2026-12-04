-- ==========================================================
-- MATERNELLE / PRIMAIRE + FRAIS ANNEXES PAR CLASSE
-- À exécuter dans l'onglet "SQL Editor" de Supabase,
-- APRÈS supabase_multi_ecoles.sql. Ré-exécutable sans risque.
--
-- La colonne level est un simple texte : les valeurs MATERNELLE et
-- PRIMAIRE n'ont besoin d'aucun changement de schéma.
-- Ce script ajoute seulement les montants des frais annexes
-- (tenue, cantine, transport), définis par l'école pour chaque classe.
-- NULL = montants par défaut de l'application (25 000 / 90 000 / 75 000).
-- ==========================================================

ALTER TABLE fee_plans ADD COLUMN IF NOT EXISTS "optionalFeeAmounts" JSONB;
