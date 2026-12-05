import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { SchoolConfig, ClassFeePlan, Student, PaymentTransaction, UserRole, TeamEntry } from '../types';

// Résultat d'une écriture : l'erreur remonte jusqu'à l'interface au lieu d'être perdue dans la console
export type WriteResult = { ok: true } | { ok: false; error: string };

export interface SchoolMembership {
  schoolId: string;
  role: UserRole;
}

function fail(context: string, message: string): WriteResult {
  console.error(`${context}:`, message);
  return { ok: false, error: message };
}

/**
 * Accès aux données Supabase.
 * Toutes les lectures et écritures sont limitées à UNE école (schoolId).
 * La base le vérifie aussi (RLS, voir supabase_multi_ecoles.sql) : un utilisateur
 * ne peut ni lire ni modifier les données d'une autre école.
 */
export const supabaseService = {
  isConfigured: () => isSupabaseConfigured,

  // --- ÉCOLE DE L'UTILISATEUR CONNECTÉ ---
  // Renvoie l'école de l'utilisateur et la crée au premier login. Null en mode démo / local.
  async ensureMySchool(defaultName?: string): Promise<SchoolMembership | null> {
    if (!supabase) return null;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;

    const { data, error } = await supabase.rpc('ensure_my_school', { p_name: defaultName || null });
    if (error) {
      console.error('Erreur récupération de l\'école (supabase_multi_ecoles.sql exécuté ?) :', error.message);
      return null;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.out_school_id) return null;
    return { schoolId: row.out_school_id, role: (row.out_role as UserRole) || 'DIRECTOR' };
  },

  // --- SCHOOL CONFIG ---
  async getSchoolConfig(schoolId: string): Promise<SchoolConfig | null> {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('school_config')
      .select('*')
      .eq('school_id', schoolId)
      .order('id', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.warn('Erreur chargement school_config depuis Supabase:', error.message);
      return null;
    }
    return data;
  },

  async saveSchoolConfig(schoolId: string, config: SchoolConfig): Promise<WriteResult> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    // Une configuration par école : son id est celui de l'école
    const { error } = await supabase
      .from('school_config')
      .upsert({ ...config, id: schoolId, school_id: schoolId }, { onConflict: 'id' });

    if (error) {
      // Base pas encore migrée (supabase_cachet.sql) : on enregistre le reste et on le signale
      if (/stampUrl/.test(error.message)) {
        const { stampUrl: _stamp, ...legacyConfig } = config;
        const retry = await supabase
          .from('school_config')
          .upsert({ ...legacyConfig, id: schoolId, school_id: schoolId }, { onConflict: 'id' });
        if (!retry.error) {
          if (!config.stampUrl) return { ok: true };
          return fail(
            'Cachet non enregistré',
            'cachet non enregistré : exécutez le script supabase_cachet.sql dans Supabase'
          );
        }
      }
      return fail('Erreur sauvegarde school_config', error.message);
    }
    return { ok: true };
  },

  // --- FEE PLANS ---
  async getFeePlans(schoolId: string): Promise<ClassFeePlan[] | null> {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('fee_plans')
      .select('*')
      .eq('school_id', schoolId);

    if (error) {
      console.warn('Erreur chargement fee_plans:', error.message);
      return null;
    }
    return data;
  },

  // Enregistre toutes les grilles de l'école et supprime en base les classes retirées
  async syncFeePlans(schoolId: string, plans: ClassFeePlan[]): Promise<WriteResult> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };

    if (plans.length > 0) {
      const { error } = await supabase
        .from('fee_plans')
        .upsert(plans.map((p) => ({ ...p, school_id: schoolId })), { onConflict: 'school_id,classId' });
      if (error) return fail('Erreur sauvegarde fee_plans', error.message);
    }

    let deletion = supabase.from('fee_plans').delete().eq('school_id', schoolId);
    if (plans.length > 0) {
      const keep = plans.map((p) => `"${p.classId.replace(/"/g, '')}"`).join(',');
      deletion = deletion.not('classId', 'in', `(${keep})`);
    }
    const { error: deleteError } = await deletion;
    if (deleteError) return fail('Erreur suppression fee_plans', deleteError.message);
    return { ok: true };
  },

  // --- STUDENTS ---
  async getStudents(schoolId: string): Promise<Student[] | null> {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('students')
      .select('*')
      .eq('school_id', schoolId)
      .order('lastName', { ascending: true });

    if (error) {
      console.warn('Erreur chargement students:', error.message);
      return null;
    }
    return data;
  },

  async addOrUpdateStudent(schoolId: string, student: Student): Promise<WriteResult> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    const { error } = await supabase
      .from('students')
      .upsert({ ...student, school_id: schoolId }, { onConflict: 'id' });

    if (error) return fail('Erreur sauvegarde student', error.message);
    return { ok: true };
  },

  async deleteStudent(schoolId: string, id: string): Promise<WriteResult> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    const { error } = await supabase
      .from('students')
      .delete()
      .eq('school_id', schoolId)
      .eq('id', id);

    if (error) return fail('Erreur suppression student', error.message);
    return { ok: true };
  },

  // --- PAYMENTS ---
  async getPayments(schoolId: string): Promise<PaymentTransaction[] | null> {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('payments')
      .select('*')
      .eq('school_id', schoolId)
      .order('timestamp', { ascending: false });

    if (error) {
      console.warn('Erreur chargement payments:', error.message);
      return null;
    }
    return data;
  },

  // Numéro de reçu séquentiel attribué par la base : REC-2026-000001, REC-2026-000002…
  async nextReceiptNumber(schoolId: string): Promise<{ ok: true; receiptNumber: string } | { ok: false; error: string }> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    const { data, error } = await supabase.rpc('next_receipt_number', { p_school: schoolId });
    if (error || typeof data !== 'string') {
      const message = error?.message || 'Numéro de reçu non attribué.';
      console.error('Erreur numéro de reçu:', message);
      return { ok: false, error: message };
    }
    return { ok: true, receiptNumber: data };
  },

  async addPayment(schoolId: string, payment: PaymentTransaction): Promise<WriteResult> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    const { error } = await supabase
      .from('payments')
      .insert({ ...payment, school_id: schoolId });

    if (error) return fail('Erreur ajout payment', error.message);
    return { ok: true };
  },

  // Avis d'annulation créé par la base (numéro ANN-…, contrôle du rôle et du motif)
  async cancelPayment(paymentId: string, reason: string): Promise<{ ok: true; payment: PaymentTransaction } | { ok: false; error: string }> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    const { data, error } = await supabase.rpc('cancel_payment', { p_payment_id: paymentId, p_reason: reason });
    if (error || !data) {
      const message = /cancel_payment/.test(error?.message || '')
        ? 'fonction absente : exécutez le script supabase_roles.sql dans Supabase'
        : error?.message || 'Annulation non enregistrée.';
      console.error('Erreur annulation de reçu:', message);
      return { ok: false, error: message };
    }
    const row = Array.isArray(data) ? data[0] : data;
    const { school_id: _school, created_at: _created, ...payment } = row as PaymentTransaction & { school_id?: string; created_at?: string };
    return { ok: true, payment: { ...payment, amount: Number(payment.amount) } };
  },

  // --- ÉQUIPE (directeur) ---
  async listTeam(schoolId: string): Promise<{ ok: true; team: TeamEntry[] } | { ok: false; error: string }> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    const { data, error } = await supabase.rpc('list_school_team', { p_school: schoolId });
    if (error) return { ok: false, error: error.message };
    const team = ((data as Record<string, string>[]) || []).map((row) => ({
      kind: row.kind as TeamEntry['kind'],
      refId: row.ref_id,
      email: row.email,
      fullName: row.full_name || '',
      role: row.role as UserRole,
      since: row.since,
    }));
    return { ok: true, team };
  },

  async inviteMember(schoolId: string, email: string, role: UserRole): Promise<WriteResult> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    const { error } = await supabase.rpc('invite_member', { p_school: schoolId, p_email: email, p_role: role });
    if (error) return fail('Erreur invitation', error.message);
    return { ok: true };
  },

  // E-mail d'invitation envoyé par le serveur (/api/team/invite-email, via Brevo)
  async sendInvitationEmail(schoolId: string, email: string): Promise<{ sent: boolean; error?: string; notConfigured?: boolean }> {
    if (!supabase) return { sent: false, error: 'Supabase non configuré.' };
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) return { sent: false, error: 'Session expirée. Reconnectez-vous.' };
    try {
      const res = await fetch('/api/team/invite-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ schoolId, email }),
      });
      const data = await res.json().catch(() => null);
      if (!data) return { sent: false, error: "Service d'envoi injoignable." };
      return { sent: Boolean(data.sent), error: data.error, notConfigured: data.reason === 'not_configured' };
    } catch {
      return { sent: false, error: "Service d'envoi injoignable." };
    }
  },

  async revokeInvitation(invitationId: string): Promise<WriteResult> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    const { error } = await supabase.rpc('revoke_invitation', { p_invitation: invitationId });
    if (error) return fail('Erreur retrait invitation', error.message);
    return { ok: true };
  },

  async updateMemberRole(schoolId: string, userId: string, role: UserRole): Promise<WriteResult> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    const { error } = await supabase.rpc('update_member_role', { p_school: schoolId, p_user: userId, p_role: role });
    if (error) return fail('Erreur changement de rôle', error.message);
    return { ok: true };
  },

  async removeMember(schoolId: string, userId: string): Promise<WriteResult> {
    if (!supabase) return { ok: false, error: 'Supabase non configuré.' };
    const { error } = await supabase.rpc('remove_member', { p_school: schoolId, p_user: userId });
    if (error) return fail('Erreur retrait membre', error.message);
    return { ok: true };
  }
};
