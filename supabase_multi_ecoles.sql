-- ==========================================================
-- MIGRATION MULTI-ÉCOLES + SÉCURITÉ (RLS) + NUMÉROS DE REÇU
-- À exécuter dans l'onglet "SQL Editor" de Supabase,
-- APRÈS supabase_schema.sql et supabase_moneroo.sql.
-- Ré-exécutable sans risque.
--
-- Ce que fait ce script :
--   1. Crée les tables `schools` (une ligne par établissement client)
--      et `school_members` (quel utilisateur appartient à quelle école).
--   2. Ajoute une colonne `school_id` à toutes les tables de données.
--   3. Rattache les données déjà présentes à une école « existante ».
--   4. SUPPRIME l'accès public (clé anon) et ne laisse chaque utilisateur
--      voir et modifier QUE les données de son école.
--   5. Ajoute une numérotation des reçus séquentielle et sans doublon
--      par école et par année : REC-2026-000001, REC-2026-000002…
--
-- IMPORTANT : déployez le nouveau code de l'application en même temps.
-- L'ancienne version ne peut plus lire les données après ce script.
-- ==========================================================

-- ----------------------------------------------------------
-- 1. Écoles et membres
-- ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS schools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" TEXT NOT NULL DEFAULT 'Mon établissement',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS school_members (
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'DIRECTOR' CHECK (role IN ('DIRECTOR', 'BURSAR', 'CASHIER', 'ADMIN')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  PRIMARY KEY (school_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_school_members_user ON school_members(user_id);

-- Compteur de reçus par école et par année (lu uniquement via la fonction next_receipt_number)
CREATE TABLE IF NOT EXISTS receipt_counters (
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  "year" INT NOT NULL,
  last_value INT NOT NULL DEFAULT 0,
  PRIMARY KEY (school_id, "year")
);

-- ----------------------------------------------------------
-- 2. Fonctions d'appartenance (SECURITY DEFINER : évitent la récursion RLS)
-- ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_school_member(p_school UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM school_members
    WHERE school_id = p_school AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.current_school_id()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT school_id FROM school_members
  WHERE user_id = auth.uid()
  ORDER BY created_at
  LIMIT 1;
$$;

-- ----------------------------------------------------------
-- 3. Colonne school_id sur toutes les tables de données
-- ----------------------------------------------------------
ALTER TABLE school_config   ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE fee_plans       ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE students        ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE payments        ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES schools(id) ON DELETE CASCADE;
ALTER TABLE online_payments ADD COLUMN IF NOT EXISTS school_id UUID REFERENCES schools(id) ON DELETE CASCADE;

-- ----------------------------------------------------------
-- 4. Reprise des données existantes
--    Tout ce qui n'a pas d'école est rattaché à UNE école « existante ».
--    Tous les comptes déjà créés deviennent directeurs de cette école :
--    supprimez ensuite dans school_members les comptes qui ne doivent pas y avoir accès.
-- ----------------------------------------------------------
DO $$
DECLARE
  v_school UUID;
  v_config_id TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM school_config WHERE school_id IS NULL)
     OR EXISTS (SELECT 1 FROM fee_plans WHERE school_id IS NULL)
     OR EXISTS (SELECT 1 FROM students WHERE school_id IS NULL)
     OR EXISTS (SELECT 1 FROM payments WHERE school_id IS NULL)
     OR EXISTS (SELECT 1 FROM online_payments WHERE school_id IS NULL) THEN

    INSERT INTO schools ("name")
    VALUES (COALESCE((SELECT "name" FROM school_config WHERE school_id IS NULL ORDER BY id LIMIT 1), 'Établissement existant'))
    RETURNING id INTO v_school;

    UPDATE school_config   SET school_id = v_school WHERE school_id IS NULL;
    UPDATE fee_plans       SET school_id = v_school WHERE school_id IS NULL;
    UPDATE students        SET school_id = v_school WHERE school_id IS NULL;
    UPDATE payments        SET school_id = v_school WHERE school_id IS NULL;
    UPDATE online_payments SET school_id = v_school WHERE school_id IS NULL;

    -- La configuration d'une école a désormais pour id l'identifiant de l'école
    SELECT id INTO v_config_id FROM school_config WHERE school_id = v_school ORDER BY id LIMIT 1;
    IF v_config_id IS NOT NULL THEN
      UPDATE school_config SET id = v_school::text WHERE id = v_config_id;
    END IF;

    INSERT INTO school_members (school_id, user_id, role)
    SELECT v_school, u.id, 'DIRECTOR' FROM auth.users u
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

-- school_id obligatoire, rempli automatiquement avec l'école de l'utilisateur connecté
ALTER TABLE school_config ALTER COLUMN school_id SET DEFAULT public.current_school_id();
ALTER TABLE fee_plans     ALTER COLUMN school_id SET DEFAULT public.current_school_id();
ALTER TABLE students      ALTER COLUMN school_id SET DEFAULT public.current_school_id();
ALTER TABLE payments      ALTER COLUMN school_id SET DEFAULT public.current_school_id();

ALTER TABLE school_config ALTER COLUMN school_id SET NOT NULL;
ALTER TABLE fee_plans     ALTER COLUMN school_id SET NOT NULL;
ALTER TABLE students      ALTER COLUMN school_id SET NOT NULL;
ALTER TABLE payments      ALTER COLUMN school_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_school_config_school   ON school_config(school_id);
CREATE INDEX IF NOT EXISTS idx_fee_plans_school       ON fee_plans(school_id);
CREATE INDEX IF NOT EXISTS idx_students_school        ON students(school_id);
CREATE INDEX IF NOT EXISTS idx_payments_school        ON payments(school_id);
CREATE INDEX IF NOT EXISTS idx_online_payments_school ON online_payments(school_id);

-- ----------------------------------------------------------
-- 5. Unicité PAR ÉCOLE (et non plus globale)
--    Deux écoles peuvent avoir une classe « cls-6e », un matricule « MAT-001 »
--    ou un reçu « REC-2026-000001 » sans conflit.
-- ----------------------------------------------------------
DO $$
DECLARE r RECORD;
BEGIN
  -- Anciennes contraintes UNIQUE globales sur students.matricule et payments."receiptNumber"
  FOR r IN
    SELECT con.conname, rel.relname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY (con.conkey)
    WHERE con.contype = 'u'
      AND array_length(con.conkey, 1) = 1
      AND ((rel.relname = 'students' AND att.attname = 'matricule')
        OR (rel.relname = 'payments' AND att.attname = 'receiptNumber'))
  LOOP
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', r.relname, r.conname);
  END LOOP;

  -- Clé primaire de fee_plans : ("classId") → (school_id, "classId")
  IF EXISTS (
    SELECT 1 FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'fee_plans' AND con.contype = 'p' AND array_length(con.conkey, 1) = 1
  ) THEN
    ALTER TABLE fee_plans DROP CONSTRAINT fee_plans_pkey;
    ALTER TABLE fee_plans ADD CONSTRAINT fee_plans_pkey PRIMARY KEY (school_id, "classId");
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_students_school_matricule ON students(school_id, matricule);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_school_receipt   ON payments(school_id, "receiptNumber");

-- ----------------------------------------------------------
-- 6. Fin de l'accès public : chaque utilisateur ne voit que son école
-- ----------------------------------------------------------
DROP POLICY IF EXISTS "Allow public select on school_config" ON school_config;
DROP POLICY IF EXISTS "Allow public insert/update on school_config" ON school_config;
DROP POLICY IF EXISTS "Allow public select on fee_plans" ON fee_plans;
DROP POLICY IF EXISTS "Allow public insert/update on fee_plans" ON fee_plans;
DROP POLICY IF EXISTS "Allow public select on students" ON students;
DROP POLICY IF EXISTS "Allow public insert/update/delete on students" ON students;
DROP POLICY IF EXISTS "Allow public select on payments" ON payments;
DROP POLICY IF EXISTS "Allow public insert/update on payments" ON payments;

ALTER TABLE schools          ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_members   ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipt_counters ENABLE ROW LEVEL SECURITY; -- aucune policy : accès via fonction uniquement
ALTER TABLE school_config    ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_plans        ENABLE ROW LEVEL SECURITY;
ALTER TABLE students         ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments         ENABLE ROW LEVEL SECURITY;

-- Écoles et appartenances : lecture de ses propres lignes seulement
DROP POLICY IF EXISTS "Membres : lecture de son école" ON schools;
CREATE POLICY "Membres : lecture de son école" ON schools
  FOR SELECT TO authenticated USING (public.is_school_member(id));

DROP POLICY IF EXISTS "Membres : lecture de ses appartenances" ON school_members;
CREATE POLICY "Membres : lecture de ses appartenances" ON school_members
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- Configuration, grilles tarifaires, élèves : lecture et écriture dans son école
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['school_config', 'fee_plans', 'students'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Ecole : lecture" ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Ecole : ajout" ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Ecole : modification" ON %I', t);
    EXECUTE format('DROP POLICY IF EXISTS "Ecole : suppression" ON %I', t);
    EXECUTE format('CREATE POLICY "Ecole : lecture" ON %I FOR SELECT TO authenticated USING (public.is_school_member(school_id))', t);
    EXECUTE format('CREATE POLICY "Ecole : ajout" ON %I FOR INSERT TO authenticated WITH CHECK (public.is_school_member(school_id))', t);
    EXECUTE format('CREATE POLICY "Ecole : modification" ON %I FOR UPDATE TO authenticated USING (public.is_school_member(school_id)) WITH CHECK (public.is_school_member(school_id))', t);
    EXECUTE format('CREATE POLICY "Ecole : suppression" ON %I FOR DELETE TO authenticated USING (public.is_school_member(school_id))', t);
  END LOOP;
END $$;

-- Paiements : lecture et ajout seulement. Un reçu encaissé ne peut être
-- ni modifié ni supprimé depuis l'application (traçabilité de la caisse).
DROP POLICY IF EXISTS "Ecole : lecture" ON payments;
DROP POLICY IF EXISTS "Ecole : ajout" ON payments;
CREATE POLICY "Ecole : lecture" ON payments
  FOR SELECT TO authenticated USING (public.is_school_member(school_id));
CREATE POLICY "Ecole : ajout" ON payments
  FOR INSERT TO authenticated WITH CHECK (public.is_school_member(school_id));

-- ----------------------------------------------------------
-- 7. Création automatique de l'école au premier login
--    Renvoie l'école (et le rôle) de l'utilisateur ; la crée si besoin.
-- ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_my_school(p_name TEXT DEFAULT NULL)
RETURNS TABLE (out_school_id UUID, out_role TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_school UUID;
  v_role TEXT;
  v_name TEXT := COALESCE(NULLIF(TRIM(p_name), ''), 'Mon établissement');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Utilisateur non authentifié';
  END IF;

  -- Évite de créer deux écoles si l'app appelle la fonction deux fois en même temps
  PERFORM pg_advisory_xact_lock(hashtext(v_uid::text));

  SELECT m.school_id, m.role INTO v_school, v_role
  FROM school_members m
  WHERE m.user_id = v_uid
  ORDER BY m.created_at
  LIMIT 1;

  IF v_school IS NULL THEN
    INSERT INTO schools ("name", created_by) VALUES (v_name, v_uid) RETURNING id INTO v_school;
    INSERT INTO school_members (school_id, user_id, role) VALUES (v_school, v_uid, 'DIRECTOR');
    INSERT INTO school_config (id, school_id, "name", country, currency, "stampText")
    VALUES (v_school::text, v_school, v_name, 'Côte d''Ivoire', 'XOF', 'SERVICE DE LA COMPTABILITÉ')
    ON CONFLICT (id) DO NOTHING;
    v_role := 'DIRECTOR';
  END IF;

  RETURN QUERY SELECT v_school, v_role;
END;
$$;

-- ----------------------------------------------------------
-- 8. Numéro de reçu séquentiel, unique par école et par année
-- ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.next_receipt_number(p_school UUID DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_school UUID := COALESCE(p_school, public.current_school_id());
  v_year INT := EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Africa/Abidjan')::INT;
  v_n INT;
BEGIN
  -- Depuis l'application : seulement pour son école. Le serveur (service role, sans auth.uid()) peut tout.
  IF v_school IS NULL OR (auth.uid() IS NOT NULL AND NOT public.is_school_member(v_school)) THEN
    RAISE EXCEPTION 'École introuvable ou accès refusé';
  END IF;

  INSERT INTO receipt_counters (school_id, "year", last_value)
  VALUES (v_school, v_year, 1)
  ON CONFLICT (school_id, "year")
  DO UPDATE SET last_value = receipt_counters.last_value + 1
  RETURNING last_value INTO v_n;

  RETURN format('REC-%s-%s', v_year, lpad(v_n::text, 6, '0'));
END;
$$;

-- Fonctions réservées aux utilisateurs connectés
REVOKE ALL ON FUNCTION public.is_school_member(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_school_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ensure_my_school(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.next_receipt_number(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_school_member(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_school_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.ensure_my_school(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.next_receipt_number(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------
-- 9. Temps réel : la caisse et le tableau de bord reçoivent les changements
--    (Supabase applique la RLS : chaque école ne reçoit que ses propres événements)
-- ----------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['payments', 'students', 'fee_plans', 'school_config'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE %I', t);
    END IF;
  END LOOP;
END $$;
