/**
 * POST /api/team/invite-email
 * Envoie l'e-mail d'invitation (en français) à un membre du personnel invité, via l'API Brevo.
 * Réservé au directeur de l'école (jeton Supabase vérifié côté serveur).
 * Body : { schoolId, email }
 *
 * Variables d'environnement Vercel (jamais préfixées VITE_) :
 *   BREVO_API_KEY       clé API Brevo (xkeysib-…)
 *   BREVO_SENDER_EMAIL  adresse expéditrice vérifiée dans Brevo
 *   BREVO_SENDER_NAME   nom affiché (défaut : ScolarPay Pro)
 */
import { getSupabaseAdmin, json } from '../_lib/supabaseAdmin.js';

const ROLE_LABELS: Record<string, string> = {
  DIRECTOR: 'Directeur',
  BURSAR: 'Économe',
  CASHIER: 'Caissier',
};

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function POST(request: Request): Promise<Response> {
  const db = getSupabaseAdmin();
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const senderEmail = process.env.BREVO_SENDER_EMAIL?.trim();
  const senderName = process.env.BREVO_SENDER_NAME?.trim() || 'ScolarPay Pro';
  if (!db || !apiKey || !senderEmail) {
    // Pas bloquant : l'invitation est enregistrée, le directeur peut la transmettre par WhatsApp
    return json({ sent: false, reason: 'not_configured', error: "Envoi d'e-mail non configuré (BREVO_API_KEY / BREVO_SENDER_EMAIL)." }, 503);
  }

  // 1. Authentification
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json({ sent: false, error: 'Session requise. Reconnectez-vous.' }, 401);
  const { data: userData, error: authError } = await db.auth.getUser(token);
  if (authError || !userData.user) return json({ sent: false, error: 'Session expirée. Reconnectez-vous.' }, 401);

  // 2. Entrées
  let body: { schoolId?: string; email?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ sent: false, error: 'Corps de requête invalide.' }, 400);
  }
  const schoolId = String(body.schoolId || '');
  const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
  if (!schoolId || !email) return json({ sent: false, error: 'École ou adresse manquante.' }, 400);

  // 3. Seul un directeur (ou admin) de cette école peut déclencher l'envoi
  const { data: member } = await db
    .from('school_members')
    .select('role')
    .eq('school_id', schoolId)
    .eq('user_id', userData.user.id)
    .maybeSingle();
  if (!member || !['DIRECTOR', 'ADMIN'].includes(member.role)) {
    return json({ sent: false, error: "Seul le directeur peut envoyer une invitation." }, 403);
  }

  // 4. L'invitation doit exister et être en attente : on n'envoie qu'à une adresse réellement invitée
  const { data: invitation } = await db
    .from('school_invitations')
    .select('id, email, role')
    .eq('school_id', schoolId)
    .is('accepted_at', null)
    .eq('email', email) // invite_member enregistre l'adresse en minuscules
    .maybeSingle();
  if (!invitation) return json({ sent: false, error: 'Aucune invitation en attente pour cette adresse.' }, 404);

  const { data: school } = await db.from('schools').select('name').eq('id', schoolId).maybeSingle();
  const schoolName = escapeHtml(String(school?.name || 'votre établissement'));
  const roleLabel = ROLE_LABELS[invitation.role] || invitation.role;
  const inviterMeta = userData.user.user_metadata || {};
  const inviter = escapeHtml(String(inviterMeta.full_name || inviterMeta.name || 'Le directeur'));
  const appUrl = (process.env.APP_URL?.replace(/\/$/, '') || new URL(request.url).origin);
  // Le lien ouvre le formulaire d'inscription avec l'adresse déjà remplie (fragment #, jamais envoyé au serveur)
  const inviteUrl = escapeHtml(`${appUrl}/#invitation=${encodeURIComponent(invitation.email)}`);
  const safeEmail = escapeHtml(invitation.email);

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;color:#1e293b">
  <h2 style="color:#4f46e5;margin-bottom:4px">ScolarPay Pro</h2>
  <h3 style="margin-top:0">Vous êtes invité(e) à rejoindre ${schoolName}</h3>
  <p>${inviter} vous invite sur ScolarPay Pro avec le rôle <strong>${escapeHtml(roleLabel)}</strong>.</p>
  <ol style="padding-left:18px;line-height:1.6">
    <li>Cliquez sur le bouton ci-dessous.</li>
    <li>Créez votre compte avec l'adresse <strong>${safeEmail}</strong> (elle est déjà remplie).</li>
    <li>Confirmez votre e-mail avec le lien reçu, puis connectez-vous.</li>
  </ol>
  <p style="margin:24px 0"><a href="${inviteUrl}" style="background:#4f46e5;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Créer mon compte</a></p>
  <p style="font-size:13px;color:#64748b">Vous rejoindrez automatiquement ${schoolName}. Si vous ne vous attendiez pas à cette invitation, ignorez cet e-mail.</p>
</div>`;

  // 5. Envoi via l'API transactionnelle Brevo
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: senderEmail, name: senderName },
        to: [{ email: invitation.email }],
        subject: `Invitation : rejoignez ${school?.name || 'votre établissement'} sur ScolarPay Pro`,
        htmlContent: html,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error('[invite-email] Brevo', res.status, detail.slice(0, 300));
      return json({ sent: false, error: `Brevo a refusé l'envoi (${res.status}).` }, 502);
    }
  } catch (err) {
    console.error('[invite-email] réseau', err);
    return json({ sent: false, error: 'Brevo injoignable.' }, 502);
  }

  return json({ sent: true });
}
