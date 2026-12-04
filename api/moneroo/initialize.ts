/**
 * POST /api/moneroo/initialize
 * Crée un lien de paiement Moneroo pour un élève. Réservé au personnel connecté (jeton Supabase).
 * Body : { studentId, amount, installmentTarget, customerEmail, customerPhone? }
 */
import crypto from 'node:crypto';
import { getSupabaseAdmin, json } from '../_lib/supabaseAdmin.js';
import { getMonerooConfig, monerooAdapter } from '../_lib/moneroo.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_AMOUNT = 50_000_000;

/** Format E.164 attendu par Moneroo. Numéro local ivoirien à 10 chiffres → +225. Sinon on n'envoie rien (champ optionnel). */
function toE164(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (trimmed.startsWith('+') && digits.length >= 8) return `+${digits}`;
  if (digits.startsWith('00') && digits.length >= 10) return `+${digits.slice(2)}`;
  if (digits.length === 10) return `+225${digits}`;
  return undefined;
}

export async function POST(request: Request): Promise<Response> {
  const db = getSupabaseAdmin();
  const moneroo = getMonerooConfig();
  if (!db || !moneroo) {
    return json({ error: "Paiement Moneroo non configuré sur le serveur (MONEROO_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY)." }, 503);
  }

  // 1. Authentification du personnel
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Session requise. Reconnectez-vous.' }, 401);
  const { data: userData, error: authError } = await db.auth.getUser(token);
  if (authError || !userData.user) return json({ error: 'Session expirée. Reconnectez-vous.' }, 401);
  const meta = userData.user.user_metadata || {};
  const initiatedBy = String(meta.full_name || meta.name || userData.user.email || 'Personnel');

  // 2. Validation des entrées
  let body: {
    studentId?: string;
    amount?: number;
    installmentTarget?: string;
    customerEmail?: string;
    customerPhone?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: 'Corps de requête invalide.' }, 400);
  }

  const amount = Math.round(Number(body.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) {
    return json({ error: 'Montant invalide.' }, 400);
  }
  const customerEmail = String(body.customerEmail || '').trim().slice(0, 254);
  if (!EMAIL_RE.test(customerEmail)) {
    return json({ error: "Une adresse e-mail valide est obligatoire pour Moneroo." }, 400);
  }
  if (!body.studentId) return json({ error: 'Élève manquant.' }, 400);

  // 3. Données de référence lues côté serveur (on ne fait pas confiance au client).
  //    L'élève doit appartenir à une école dont l'utilisateur est membre.
  const [{ data: memberships, error: membershipError }, { data: student }] = await Promise.all([
    db.from('school_members').select('school_id').eq('user_id', userData.user.id),
    db.from('students').select('*').eq('id', body.studentId).maybeSingle(),
  ]);
  if (membershipError) {
    console.error('[moneroo] lecture school_members', membershipError.message);
    return json({ error: 'Impossible de vérifier votre école (supabase_multi_ecoles.sql exécuté ?).' }, 500);
  }
  const mySchools = new Set((memberships || []).map((m: { school_id: string }) => m.school_id));
  if (!student || !student.school_id || !mySchools.has(student.school_id)) {
    return json({ error: 'Élève introuvable dans votre école.' }, 404);
  }

  const { data: school } = await db
    .from('school_config')
    .select('*')
    .eq('school_id', student.school_id)
    .order('id', { ascending: true })
    .limit(1)
    .maybeSingle();

  const currency = String(school?.currency || 'XOF').toUpperCase();
  // Moneroo attend des unités entières pour le XOF ; les autres devises n'ont pas été validées
  if (currency !== 'XOF') {
    return json({ error: `Le paiement Moneroo n'est activé que pour le XOF (devise actuelle : ${currency}).` }, 400);
  }

  const studentName = `${student.lastName} ${student.firstName}`.trim();
  const installmentTarget = (body.installmentTarget || 'Frais de scolarité').trim().slice(0, 120);
  const schoolName = school?.name || null;

  // 4. Ligne « pending » AVANT l'appel Moneroo : le webhook peut arriver avant la réponse HTTP
  const id = crypto.randomUUID();
  const { error: insertError } = await db.from('online_payments').insert({
    id,
    provider: 'moneroo',
    status: 'pending',
    school_id: student.school_id,
    studentId: student.id,
    studentName,
    studentMatricule: student.matricule,
    className: student.className,
    amount,
    currency,
    installmentTarget,
    customerEmail,
    customerPhone: body.customerPhone ? String(body.customerPhone).slice(0, 32) : null,
    initiatedBy,
    schoolName,
  });
  if (insertError) {
    console.error('[moneroo] insertion online_payments', insertError.message);
    return json({ error: "Impossible d'enregistrer la demande de paiement (table online_payments créée ?)." }, 500);
  }

  // 5. Appel Moneroo
  const appUrl = process.env.APP_URL?.replace(/\/$/, '') || new URL(request.url).origin;
  const result = await monerooAdapter.initiatePayment(
    {
      amount,
      currency,
      description: `Scolarité ${studentName} (${student.className}) – ${installmentTarget}${schoolName ? ` – ${schoolName}` : ''}`,
      returnUrl: `${appUrl}/paiement/retour?ref=${id}`,
      customerEmail,
      customerName: student.guardianName || studentName,
      customerPhone: toE164(body.customerPhone),
      metadata: { paymentId: id, studentId: student.id, matricule: student.matricule },
    },
    moneroo.secretKey,
  );

  if (!result.ok) {
    await db.from('online_payments').update({ status: 'failed', failureReason: result.error }).eq('id', id);
    return json({ error: result.error }, 502);
  }

  await db
    .from('online_payments')
    .update({ providerTransactionId: result.providerTransactionId, checkoutUrl: result.checkoutUrl })
    .eq('id', id);

  return json({ reference: id, checkoutUrl: result.checkoutUrl });
}
