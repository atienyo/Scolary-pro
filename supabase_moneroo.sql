-- ==========================================================
-- MIGRATION MONEROO - PAIEMENTS EN LIGNE (Mobile Money & Carte)
-- À exécuter dans l'onglet "SQL Editor" de Supabase, APRÈS supabase_schema.sql.
-- Ré-exécutable sans risque.
-- ==========================================================

-- 1. Demandes de paiement en ligne (une ligne par lien Moneroo généré)
CREATE TABLE IF NOT EXISTS online_payments (
  id TEXT PRIMARY KEY,                               -- UUID, transmis à Moneroo dans metadata.paymentId
  provider TEXT NOT NULL DEFAULT 'moneroo',
  status TEXT NOT NULL DEFAULT 'pending',            -- pending | completed | failed
  "studentId" TEXT NOT NULL,
  "studentName" TEXT NOT NULL,
  "studentMatricule" TEXT NOT NULL,
  "className" TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  currency TEXT NOT NULL,
  "installmentTarget" TEXT NOT NULL,
  "customerEmail" TEXT,
  "customerPhone" TEXT,
  "initiatedBy" TEXT,
  "schoolName" TEXT,
  "providerTransactionId" TEXT UNIQUE,               -- id Moneroo (py_...)
  "checkoutUrl" TEXT,
  "paymentId" TEXT,                                  -- payments.id de la quittance émise
  "failureReason" TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  "completedAt" TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_online_payments_student ON online_payments("studentId");
CREATE INDEX IF NOT EXISTS idx_online_payments_status ON online_payments(status);

-- 2. Dédoublonnage des webhooks (Moneroo renvoie le même événement plusieurs fois)
CREATE TABLE IF NOT EXISTS processed_events (
  provider TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "processedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  PRIMARY KEY (provider, "eventId")
);

-- 3. RLS activée SANS policy : seules les fonctions serveur (clé service_role) y accèdent.
--    Ces tables contiennent des e-mails / téléphones de parents : ne pas ajouter de policy publique.
ALTER TABLE online_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE processed_events ENABLE ROW LEVEL SECURITY;

-- 4. Temps réel sur les paiements : la quittance Moneroo apparaît instantanément au guichet
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'payments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE payments;
  END IF;
END $$;

-- 5. (Optionnel) Purge des événements de plus de 24 h, à planifier avec pg_cron :
-- DELETE FROM processed_events WHERE "processedAt" < NOW() - INTERVAL '24 hours';
