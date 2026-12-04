import { supabase, isSupabaseConfigured } from '../lib/supabase';

// Dossier de l'école connectée : les fichiers de chaque école sont rangés séparément
let schoolFolder = 'sans-ecole';

// Seules les images sont acceptées : l'extension vient du type réel, pas du nom du fichier
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function checkImage(file: File): string | null {
  if (!IMAGE_EXTENSIONS[file.type]) return 'Format non accepté : choisissez une image PNG, JPEG, WebP ou GIF.';
  if (file.size > MAX_IMAGE_BYTES) return 'Image trop lourde (5 Mo maximum).';
  return null;
}

export const storageService = {
  isConfigured: () => isSupabaseConfigured,

  setSchool(schoolId: string | null) {
    schoolFolder = schoolId ? schoolId.replace(/[^a-zA-Z0-9_-]/g, '_') : 'sans-ecole';
  },

  // Upload du logo de l'école
  async uploadSchoolLogo(file: File): Promise<{ url: string | null; error?: string }> {
    const invalid = checkImage(file);
    if (invalid) return { url: null, error: invalid };
    if (!supabase) {
      return this.readFileAsDataUrl(file);
    }

    try {
      const fileExt = IMAGE_EXTENSIONS[file.type];
      const fileName = `logo_${Date.now()}.${fileExt}`;
      const filePath = `${schoolFolder}/logos/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('school-assets')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: true
        });

      if (uploadError) {
        console.warn('Erreur Supabase Storage upload, fallback base64:', uploadError.message);
        return this.readFileAsDataUrl(file);
      }

      const { data: { publicUrl } } = supabase.storage
        .from('school-assets')
        .getPublicUrl(filePath);

      return { url: publicUrl };
    } catch (err: any) {
      return this.readFileAsDataUrl(file);
    }
  },

  // Upload du cachet / tampon officiel
  async uploadSchoolStamp(file: File): Promise<{ url: string | null; error?: string }> {
    const invalid = checkImage(file);
    if (invalid) return { url: null, error: invalid };
    if (!supabase) {
      return this.readFileAsDataUrl(file);
    }

    try {
      const fileExt = IMAGE_EXTENSIONS[file.type];
      const fileName = `stamp_${Date.now()}.${fileExt}`;
      const filePath = `${schoolFolder}/stamps/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('school-assets')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: true
        });

      if (uploadError) {
        return this.readFileAsDataUrl(file);
      }

      const { data: { publicUrl } } = supabase.storage
        .from('school-assets')
        .getPublicUrl(filePath);

      return { url: publicUrl };
    } catch (err: any) {
      return this.readFileAsDataUrl(file);
    }
  },

  // Upload de la photo d'identité d'un élève
  async uploadStudentAvatar(studentId: string, file: File): Promise<{ url: string | null; error?: string }> {
    const invalid = checkImage(file);
    if (invalid) return { url: null, error: invalid };
    if (!supabase) {
      return this.readFileAsDataUrl(file);
    }

    try {
      const fileExt = IMAGE_EXTENSIONS[file.type];
      const cleanStudentId = studentId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileName = `${cleanStudentId}_${Date.now()}.${fileExt}`;
      const filePath = `${schoolFolder}/avatars/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('student-avatars')
        .upload(filePath, file, {
          cacheControl: '3600',
          upsert: true
        });

      if (uploadError) {
        return this.readFileAsDataUrl(file);
      }

      const { data: { publicUrl } } = supabase.storage
        .from('student-avatars')
        .getPublicUrl(filePath);

      return { url: publicUrl };
    } catch (err: any) {
      return this.readFileAsDataUrl(file);
    }
  },

  // Utilitaire pour convertir un fichier en base64 (fallback local/hors ligne)
  readFileAsDataUrl(file: File): Promise<{ url: string; error?: string }> {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        resolve({ url: reader.result as string });
      };
      reader.onerror = () => {
        resolve({ url: '', error: 'Impossible de lire le fichier image.' });
      };
      reader.readAsDataURL(file);
    });
  }
};
