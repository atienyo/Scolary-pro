-- ==========================================================
-- SÉCURITÉ DES FICHIERS (Supabase Storage)
-- À exécuter dans le SQL Editor de Supabase, APRÈS supabase_multi_ecoles.sql.
-- Ré-exécutable sans risque.
--
-- L'application range les fichiers de chaque école dans un dossier à son nom :
--   school-assets/<id de l'école>/logos/…   et   …/stamps/…
--   student-avatars/<id de l'école>/avatars/…
-- Ce script n'autorise un utilisateur connecté à déposer, remplacer ou supprimer
-- des fichiers QUE dans le dossier de son école. Sans lui, selon la configuration
-- des buckets, n'importe quel compte pourrait écraser le logo ou le cachet d'une
-- autre école.
--
-- Les buckets restent « publics » en lecture : les images s'affichent via leur URL
-- (difficile à deviner) sur les reçus et dans l'application.
--
-- APRÈS EXÉCUTION : dans Storage > Policies, supprimez toute ancienne policy plus
-- large sur ces deux buckets (par ex. « Allow all uploads ») : les policies
-- s'additionnent, une seule règle trop permissive annule la protection.
-- ==========================================================

INSERT INTO storage.buckets (id, name, public)
VALUES ('school-assets', 'school-assets', true),
       ('student-avatars', 'student-avatars', true)
ON CONFLICT (id) DO NOTHING;

-- Vrai si le premier dossier du chemin est une école dont l'utilisateur est membre
CREATE OR REPLACE FUNCTION public.owns_storage_folder(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM school_members
    WHERE user_id = auth.uid()
      AND school_id::text = (storage.foldername(p_name))[1]
  );
$$;

REVOKE ALL ON FUNCTION public.owns_storage_folder(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owns_storage_folder(TEXT) TO authenticated;

DROP POLICY IF EXISTS "Ecole : lecture de ses fichiers" ON storage.objects;
DROP POLICY IF EXISTS "Ecole : depot de fichiers" ON storage.objects;
DROP POLICY IF EXISTS "Ecole : remplacement de fichiers" ON storage.objects;
DROP POLICY IF EXISTS "Ecole : suppression de fichiers" ON storage.objects;

-- Nécessaire au remplacement (upsert) d'un fichier existant
CREATE POLICY "Ecole : lecture de ses fichiers" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('school-assets', 'student-avatars') AND public.owns_storage_folder(name));

CREATE POLICY "Ecole : depot de fichiers" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('school-assets', 'student-avatars') AND public.owns_storage_folder(name));

CREATE POLICY "Ecole : remplacement de fichiers" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id IN ('school-assets', 'student-avatars') AND public.owns_storage_folder(name))
  WITH CHECK (bucket_id IN ('school-assets', 'student-avatars') AND public.owns_storage_folder(name));

CREATE POLICY "Ecole : suppression de fichiers" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id IN ('school-assets', 'student-avatars') AND public.owns_storage_folder(name));
