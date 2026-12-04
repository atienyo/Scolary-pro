-- ==========================================================
-- SCRIPT D'INITIALISATION SUPABASE - SAAS PAIEMENT SCOLARITÉ
-- Exécutez ce script dans l'onglet "SQL Editor" de votre tableau de bord Supabase
-- ==========================================================

-- 1. Table de configuration de l'établissement
CREATE TABLE IF NOT EXISTS school_config (
  id TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "shortName" TEXT,
  motto TEXT,
  code TEXT,
  address TEXT,
  city TEXT,
  country TEXT,
  phone TEXT,
  email TEXT,
  currency TEXT DEFAULT 'XOF',
  "academicYear" TEXT,
  "directorName" TEXT,
  "bursarName" TEXT,
  "stampText" TEXT,
  "logoUrl" TEXT,
  "stampUrl" TEXT,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Table des grilles tarifaires par classe
CREATE TABLE IF NOT EXISTS fee_plans (
  "classId" TEXT PRIMARY KEY,
  "className" TEXT NOT NULL,
  level TEXT NOT NULL,
  "totalTuition" NUMERIC NOT NULL DEFAULT 0,
  installments JSONB NOT NULL DEFAULT '[]'::jsonb,
  "optionalFeeAmounts" JSONB,                        -- tenue / cantine / transport (FCFA) ; NULL = montants par défaut
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Table des élèves
CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  matricule TEXT NOT NULL UNIQUE,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  gender TEXT DEFAULT 'M',
  "birthDate" TEXT,
  "classId" TEXT NOT NULL,
  "className" TEXT NOT NULL,
  level TEXT NOT NULL,
  "avatarUrl" TEXT,
  "guardianName" TEXT NOT NULL,
  "guardianRelation" TEXT,
  "guardianPhone" TEXT NOT NULL,
  "guardianEmail" TEXT,
  "discountType" TEXT DEFAULT 'NONE',
  "discountPercentage" NUMERIC DEFAULT 0,
  "optionalFees" JSONB DEFAULT '{"canteen": false, "transport": false, "uniform": false}'::jsonb,
  "enrollmentDate" TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 4. Table des paiements et transactions
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  "receiptNumber" TEXT NOT NULL UNIQUE,
  "studentId" TEXT NOT NULL,
  "studentName" TEXT NOT NULL,
  "studentMatricule" TEXT NOT NULL,
  "className" TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  method TEXT NOT NULL,
  reference TEXT,
  "cashierName" TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  notes TEXT,
  "installmentTarget" TEXT NOT NULL,
  "cashGiven" NUMERIC,
  "cashReturned" NUMERIC,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Index pour optimiser les recherches
CREATE INDEX IF NOT EXISTS idx_students_class ON students("classId");
CREATE INDEX IF NOT EXISTS idx_students_matricule ON students(matricule);
CREATE INDEX IF NOT EXISTS idx_payments_student ON payments("studentId");
CREATE INDEX IF NOT EXISTS idx_payments_receipt ON payments("receiptNumber");

-- Row Level Security activée SANS accès public.
-- Les règles d'accès (chaque utilisateur ne voit que son école) sont créées par
-- supabase_multi_ecoles.sql, à exécuter juste après ce script.
-- NE JAMAIS ajouter ici de policy « USING (true) » : elle rouvrirait toutes les
-- données de toutes les écoles à n'importe qui (les policies s'additionnent).
ALTER TABLE school_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
