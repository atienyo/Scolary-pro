-- ==========================================================
-- RÔLES, INVITATION DU PERSONNEL ET ANNULATION DE REÇUS
-- À exécuter dans le SQL Editor de Supabase, APRÈS supabase_multi_ecoles.sql
-- (et après supabase_cachet.sql / supabase_storage.sql si vous les utilisez).
-- Ré-exécutable sans risque.
--
-- Ce que fait ce script :
--   1. Les droits dépendent du rôle dans l'école (table school_members) :
--        DIRECTEUR : tout, y compris l'équipe et les paramètres de l'école ;
--        ÉCONOME   : grilles tarifaires, élèves, encaissement, annulation de reçus ;
--        CAISSIER  : encaissement, inscription et modification d'élèves.
--   2. Le directeur invite son personnel par e-mail. À sa première connexion,
--      la personne invitée rejoint l'école avec le rôle prévu, au lieu de
--      créer sa propre école.
--   3. Un reçu ne se supprime jamais : on l'annule par un AVIS D'ANNULATION
--      (montant négatif, numéro ANN-2026-000001, motif obligatoire).
--
-- IMPORTANT : activez « Confirm email » dans Authentication > Providers > Email.
-- Sinon, quelqu'un pourrait créer un compte avec l'adresse d'un invité
-- sans posséder cette boîte mail.
-- ==========================================================

-- ----------------------------------------------------------
-- 1. Rôle de l'utilisateur connecté dans une école
-- ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_school_role(p_school UUID, p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM school_members
    WHERE school_id = p_school
      AND user_id = auth.uid()
      AND (role = ANY (p_roles) OR role = 'ADMIN')
  );
$$;

REVOKE ALL ON FUNCTION public.has_school_role(UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_school_role(UUID, TEXT[]) TO authenticated, service_role;

-- ----------------------------------------------------------
-- 2. Colonnes d'annulation sur les paiements
-- ----------------------------------------------------------
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "cancelsPaymentId" TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS "cancelReason" TEXT;

-- Un reçu ne peut être annulé qu'une seule fois
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_cancels
  ON payments(school_id, "cancelsPaymentId") WHERE "cancelsPaymentId" IS NOT NULL;

-- Compteur séparé : les numéros REC-… restent continus, sans trou
CREATE TABLE IF NOT EXISTS cancellation_counters (
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  "year" INT NOT NULL,
  last_value INT NOT NULL DEFAULT 0,
  PRIMARY KEY (school_id, "year")
);
ALTER TABLE cancellation_counters ENABLE ROW LEVEL SECURITY; -- aucune policy : accès via fonction uniquement

-- ----------------------------------------------------------
-- 3. Droits par rôle (remplacent les policies « tout membre » de supabase_multi_ecoles.sql)
-- ----------------------------------------------------------

-- Paramètres de l'école : lecture par tous les membres, modification par le directeur
DROP POLICY IF EXISTS "Ecole : ajout" ON school_config;
DROP POLICY IF EXISTS "Ecole : modification" ON school_config;
DROP POLICY IF EXISTS "Ecole : suppression" ON school_config;
CREATE POLICY "Ecole : ajout" ON school_config FOR INSERT TO authenticated
  WITH CHECK (public.has_school_role(school_id, ARRAY['DIRECTOR']));
CREATE POLICY "Ecole : modification" ON school_config FOR UPDATE TO authenticated
  USING (public.has_school_role(school_id, ARRAY['DIRECTOR']))
  WITH CHECK (public.has_school_role(school_id, ARRAY['DIRECTOR']));
-- (pas de suppression depuis l'application)

-- Grilles tarifaires : directeur et économe
DROP POLICY IF EXISTS "Ecole : ajout" ON fee_plans;
DROP POLICY IF EXISTS "Ecole : modification" ON fee_plans;
DROP POLICY IF EXISTS "Ecole : suppression" ON fee_plans;
CREATE POLICY "Ecole : ajout" ON fee_plans FOR INSERT TO authenticated
  WITH CHECK (public.has_school_role(school_id, ARRAY['DIRECTOR', 'BURSAR']));
CREATE POLICY "Ecole : modification" ON fee_plans FOR UPDATE TO authenticated
  USING (public.has_school_role(school_id, ARRAY['DIRECTOR', 'BURSAR']))
  WITH CHECK (public.has_school_role(school_id, ARRAY['DIRECTOR', 'BURSAR']));
CREATE POLICY "Ecole : suppression" ON fee_plans FOR DELETE TO authenticated
  USING (public.has_school_role(school_id, ARRAY['DIRECTOR', 'BURSAR']));

-- Élèves : tout le personnel inscrit et modifie, seuls directeur et économe suppriment
DROP POLICY IF EXISTS "Ecole : suppression" ON students;
CREATE POLICY "Ecole : suppression" ON students FOR DELETE TO authenticated
  USING (public.has_school_role(school_id, ARRAY['DIRECTOR', 'BURSAR']));

-- Paiements : un encaissement est toujours positif. Les avis d'annulation
-- (montant négatif) ne passent que par la fonction cancel_payment ci-dessous.
DROP POLICY IF EXISTS "Ecole : ajout" ON payments;
CREATE POLICY "Ecole : ajout" ON payments FOR INSERT TO authenticated
  WITH CHECK (
    public.is_school_member(school_id)
    AND amount > 0
    AND "cancelsPaymentId" IS NULL
    AND "cancelReason" IS NULL
  );

-- ----------------------------------------------------------
-- 4. Invitations du personnel
-- ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS school_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('DIRECTOR', 'BURSAR', 'CASHIER')),
  invited_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  accepted_at TIMESTAMP WITH TIME ZONE,
  accepted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
-- Une seule invitation en attente par adresse
CREATE UNIQUE INDEX IF NOT EXISTS uq_invitations_pending
  ON school_invitations(lower(email)) WHERE accepted_at IS NULL;
ALTER TABLE school_invitations ENABLE ROW LEVEL SECURITY; -- aucune policy : accès via fonctions uniquement

-- Inviter un membre (directeur uniquement)
CREATE OR REPLACE FUNCTION public.invite_member(p_school UUID, p_email TEXT, p_role TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_email TEXT := lower(trim(p_email));
  v_id UUID;
BEGIN
  IF NOT public.has_school_role(p_school, ARRAY['DIRECTOR']) THEN
    RAISE EXCEPTION 'Seul le directeur peut inviter du personnel.';
  END IF;
  IF p_role NOT IN ('DIRECTOR', 'BURSAR', 'CASHIER') THEN
    RAISE EXCEPTION 'Rôle inconnu : %', p_role;
  END IF;
  IF v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' OR length(v_email) > 254 THEN
    RAISE EXCEPTION 'Adresse e-mail invalide.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM school_members m JOIN auth.users u ON u.id = m.user_id
    WHERE m.school_id = p_school AND lower(u.email) = v_email
  ) THEN
    RAISE EXCEPTION 'Cette personne fait déjà partie de l''équipe.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM school_invitations
    WHERE lower(email) = v_email AND accepted_at IS NULL AND school_id <> p_school
  ) THEN
    RAISE EXCEPTION 'Cette adresse est déjà invitée par un autre établissement.';
  END IF;

  -- Nouvelle invitation, ou mise à jour du rôle d'une invitation en attente
  UPDATE school_invitations SET role = p_role, invited_by = auth.uid(), created_at = NOW()
  WHERE school_id = p_school AND lower(email) = v_email AND accepted_at IS NULL
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    INSERT INTO school_invitations (school_id, email, role, invited_by)
    VALUES (p_school, v_email, p_role, auth.uid())
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END;
$$;

-- Retirer une invitation en attente (directeur)
CREATE OR REPLACE FUNCTION public.revoke_invitation(p_invitation UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_school UUID;
BEGIN
  SELECT school_id INTO v_school FROM school_invitations WHERE id = p_invitation AND accepted_at IS NULL;
  IF v_school IS NULL OR NOT public.has_school_role(v_school, ARRAY['DIRECTOR']) THEN
    RAISE EXCEPTION 'Invitation introuvable ou accès refusé.';
  END IF;
  DELETE FROM school_invitations WHERE id = p_invitation;
END;
$$;

-- Équipe de l'école : membres et invitations en attente (directeur)
CREATE OR REPLACE FUNCTION public.list_school_team(p_school UUID)
RETURNS TABLE (
  kind TEXT,          -- 'MEMBER' ou 'INVITATION'
  ref_id TEXT,        -- user_id du membre ou id de l'invitation
  email TEXT,
  full_name TEXT,
  role TEXT,
  since TIMESTAMP WITH TIME ZONE
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.has_school_role(p_school, ARRAY['DIRECTOR']) THEN
    RAISE EXCEPTION 'Seul le directeur peut consulter l''équipe.';
  END IF;

  RETURN QUERY
    SELECT 'MEMBER'::TEXT, m.user_id::TEXT, u.email::TEXT,
           COALESCE(u.raw_user_meta_data->>'full_name', '')::TEXT, m.role, m.created_at
    FROM school_members m JOIN auth.users u ON u.id = m.user_id
    WHERE m.school_id = p_school
    UNION ALL
    SELECT 'INVITATION'::TEXT, i.id::TEXT, i.email, ''::TEXT, i.role, i.created_at
    FROM school_invitations i
    WHERE i.school_id = p_school AND i.accepted_at IS NULL
    ORDER BY 1 DESC, 6;
END;
$$;

-- Changer le rôle d'un membre (directeur). L'école garde toujours au moins un directeur.
CREATE OR REPLACE FUNCTION public.update_member_role(p_school UUID, p_user UUID, p_role TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.has_school_role(p_school, ARRAY['DIRECTOR']) THEN
    RAISE EXCEPTION 'Seul le directeur peut modifier les rôles.';
  END IF;
  IF p_role NOT IN ('DIRECTOR', 'BURSAR', 'CASHIER') THEN
    RAISE EXCEPTION 'Rôle inconnu : %', p_role;
  END IF;
  IF p_role <> 'DIRECTOR' AND NOT EXISTS (
    SELECT 1 FROM school_members
    WHERE school_id = p_school AND role IN ('DIRECTOR', 'ADMIN') AND user_id <> p_user
  ) THEN
    RAISE EXCEPTION 'L''établissement doit garder au moins un directeur.';
  END IF;
  UPDATE school_members SET role = p_role WHERE school_id = p_school AND user_id = p_user;
END;
$$;

-- Retirer un membre de l'équipe (directeur, pas soi-même)
CREATE OR REPLACE FUNCTION public.remove_member(p_school UUID, p_user UUID)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.has_school_role(p_school, ARRAY['DIRECTOR']) THEN
    RAISE EXCEPTION 'Seul le directeur peut retirer un membre.';
  END IF;
  IF p_user = auth.uid() THEN
    RAISE EXCEPTION 'Vous ne pouvez pas vous retirer vous-même.';
  END IF;
  DELETE FROM school_members WHERE school_id = p_school AND user_id = p_user;
END;
$$;

-- ----------------------------------------------------------
-- 5. Première connexion : l'invité rejoint l'école qui l'a invité
--    (sinon, comme avant, une nouvelle école est créée et il en est directeur)
-- ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_my_school(p_name TEXT DEFAULT NULL)
RETURNS TABLE (out_school_id UUID, out_role TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_confirmed BOOLEAN;
  v_school UUID;
  v_role TEXT;
  v_invite school_invitations%ROWTYPE;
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

  SELECT lower(u.email), (u.email_confirmed_at IS NOT NULL) INTO v_email, v_confirmed
  FROM auth.users u WHERE u.id = v_uid;

  -- Invitation en attente pour cette adresse (adresse confirmée uniquement)
  IF v_confirmed THEN
    SELECT * INTO v_invite FROM school_invitations
    WHERE lower(email) = v_email AND accepted_at IS NULL
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  -- Personne invitée qui s'était déjà connectée avant l'invitation : la connexion lui avait
  -- créé une école vide dont elle est directrice. On supprime cette école vide pour qu'elle
  -- rejoigne l'école qui l'invite. Une école qui contient des données n'est jamais supprimée :
  -- dans ce cas l'invitation reste en attente.
  IF v_school IS NOT NULL AND v_invite.id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM school_members m
    WHERE m.user_id = v_uid AND (
      m.school_id = v_invite.school_id
      OR NOT EXISTS (SELECT 1 FROM schools s WHERE s.id = m.school_id AND s.created_by = v_uid)
      OR EXISTS (SELECT 1 FROM school_members o WHERE o.school_id = m.school_id AND o.user_id <> v_uid)
      OR EXISTS (SELECT 1 FROM students st WHERE st.school_id = m.school_id)
      OR EXISTS (SELECT 1 FROM payments p WHERE p.school_id = m.school_id)
      OR EXISTS (SELECT 1 FROM online_payments op WHERE op.school_id = m.school_id)
      OR EXISTS (SELECT 1 FROM school_invitations si WHERE si.school_id = m.school_id)
    )
  ) THEN
    DELETE FROM schools s
    WHERE s.created_by = v_uid
      AND s.id IN (SELECT m.school_id FROM school_members m WHERE m.user_id = v_uid);
    v_school := NULL;
  END IF;

  IF v_school IS NULL THEN
    IF v_invite.id IS NOT NULL THEN
      INSERT INTO school_members (school_id, user_id, role)
      VALUES (v_invite.school_id, v_uid, v_invite.role)
      ON CONFLICT (school_id, user_id) DO NOTHING;
      UPDATE school_invitations SET accepted_at = NOW(), accepted_by = v_uid WHERE id = v_invite.id;
      v_school := v_invite.school_id;
      v_role := v_invite.role;
    ELSE
      INSERT INTO schools ("name", created_by) VALUES (v_name, v_uid) RETURNING id INTO v_school;
      INSERT INTO school_members (school_id, user_id, role) VALUES (v_school, v_uid, 'DIRECTOR');
      INSERT INTO school_config (id, school_id, "name", country, currency, "stampText")
      VALUES (v_school::text, v_school, v_name, 'Côte d''Ivoire', 'XOF', 'SERVICE DE LA COMPTABILITÉ')
      ON CONFLICT (id) DO NOTHING;
      v_role := 'DIRECTOR';
    END IF;
  END IF;

  RETURN QUERY SELECT v_school, v_role;
END;
$$;

-- ----------------------------------------------------------
-- 6. Annulation d'un reçu (directeur ou économe)
--    Crée un avis d'annulation : même élève, montant négatif, motif obligatoire.
--    Le reçu d'origine reste en base, marqué comme annulé par cet avis.
-- ----------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_payment(p_payment_id TEXT, p_reason TEXT)
RETURNS payments
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_orig payments%ROWTYPE;
  v_new payments%ROWTYPE;
  v_reason TEXT := trim(COALESCE(p_reason, ''));
  v_year INT := EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Africa/Abidjan')::INT;
  v_n INT;
  v_name TEXT;
  v_role TEXT;
BEGIN
  SELECT * INTO v_orig FROM payments WHERE id = p_payment_id;
  IF v_orig.id IS NULL OR NOT public.has_school_role(v_orig.school_id, ARRAY['DIRECTOR', 'BURSAR']) THEN
    RAISE EXCEPTION 'Reçu introuvable ou annulation non autorisée (directeur ou économe uniquement).';
  END IF;
  IF v_orig."cancelsPaymentId" IS NOT NULL OR v_orig.amount <= 0 THEN
    RAISE EXCEPTION 'Un avis d''annulation ne peut pas lui-même être annulé.';
  END IF;
  IF length(v_reason) < 5 THEN
    RAISE EXCEPTION 'Indiquez le motif de l''annulation (5 caractères minimum).';
  END IF;

  -- Verrou par école : deux annulations simultanées du même reçu sont impossibles
  PERFORM pg_advisory_xact_lock(hashtext('cancel-' || v_orig.school_id::text));
  IF EXISTS (SELECT 1 FROM payments WHERE school_id = v_orig.school_id AND "cancelsPaymentId" = v_orig.id) THEN
    RAISE EXCEPTION 'Ce reçu a déjà été annulé.';
  END IF;

  INSERT INTO cancellation_counters (school_id, "year", last_value)
  VALUES (v_orig.school_id, v_year, 1)
  ON CONFLICT (school_id, "year")
  DO UPDATE SET last_value = cancellation_counters.last_value + 1
  RETURNING last_value INTO v_n;

  SELECT COALESCE(NULLIF(u.raw_user_meta_data->>'full_name', ''), u.email) INTO v_name
  FROM auth.users u WHERE u.id = auth.uid();
  SELECT m.role INTO v_role FROM school_members m
  WHERE m.school_id = v_orig.school_id AND m.user_id = auth.uid();

  INSERT INTO payments (
    id, school_id, "receiptNumber", "studentId", "studentName", "studentMatricule", "className",
    amount, method, reference, "cashierName", "timestamp", notes, "installmentTarget",
    "cancelsPaymentId", "cancelReason"
  ) VALUES (
    'pay-ann-' || gen_random_uuid()::text,
    v_orig.school_id,
    format('ANN-%s-%s', v_year, lpad(v_n::text, 6, '0')),
    v_orig."studentId", v_orig."studentName", v_orig."studentMatricule", v_orig."className",
    -v_orig.amount,
    v_orig.method,
    v_orig."receiptNumber",
    format('%s (%s)', COALESCE(v_name, 'Personnel'),
      CASE v_role WHEN 'BURSAR' THEN 'Économe' ELSE 'Directeur' END),
    to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    left(v_reason, 500),
    'Annulation du reçu ' || v_orig."receiptNumber",
    v_orig.id,
    left(v_reason, 500)
  )
  RETURNING * INTO v_new;

  RETURN v_new;
END;
$$;

-- ----------------------------------------------------------
-- 7. Fonctions réservées aux utilisateurs connectés
-- ----------------------------------------------------------
REVOKE ALL ON FUNCTION public.invite_member(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_invitation(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_school_team(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_member_role(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_member(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ensure_my_school(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_payment(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invite_member(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_invitation(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_school_team(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_member_role(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_member(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_my_school(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_payment(TEXT, TEXT) TO authenticated;
