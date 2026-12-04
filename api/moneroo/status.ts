/**
 * GET /api/moneroo/status?ref=<uuid>
 * Consulté par le guichet (modale de paiement) et par la page publique de retour du parent.
 * Si la ligne est encore « pending », on interroge Moneroo côté serveur : le paiement est donc
 * enregistré même si le webhook n'est pas (encore) arrivé. Les paramètres de l'URL de retour ne font jamais foi.
 */
import { getSupabaseAdmin, json } from '../_lib/supabaseAdmin.js';
import { getMonerooConfig, monerooAdapter } from '../_lib/moneroo.js';
import { getOnlinePayment, settleOnlinePayment } from '../_lib/onlinePayments.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request): Promise<Response> {
  const db = getSupabaseAdmin();
  const moneroo = getMonerooConfig();
  if (!db || !moneroo) return json({ error: 'Paiement Moneroo non configuré sur le serveur.' }, 503);

  const ref = new URL(request.url).searchParams.get('ref') || '';
  if (!UUID_RE.test(ref)) return json({ error: 'Référence invalide.' }, 400);

  let row = await getOnlinePayment(db, ref);
  if (!row) return json({ error: 'Paiement introuvable.' }, 404);

  if (row.status === 'pending' && row.providerTransactionId) {
    const live = await monerooAdapter.verifyPayment(row.providerTransactionId, moneroo.secretKey);
    if (live) {
      try {
        row = await settleOnlinePayment(db, row, live);
      } catch (err) {
        console.error('[moneroo-status] échec du règlement', (err as Error).message);
      }
    }
  }

  // Page publique : uniquement les champs du reçu (pas de school_id ni de colonnes internes)
  let payment = null;
  if (row.status === 'completed' && row.paymentId) {
    const { data } = await db
      .from('payments')
      .select('id, receiptNumber, studentId, studentName, studentMatricule, className, amount, method, reference, cashierName, timestamp, notes, installmentTarget')
      .eq('id', row.paymentId)
      .maybeSingle();
    payment = data;
  }

  return json({
    reference: row.id,
    status: row.status,
    amount: Number(row.amount),
    currency: row.currency,
    studentName: row.studentName,
    className: row.className,
    installmentTarget: row.installmentTarget,
    schoolName: row.schoolName,
    checkoutUrl: row.status === 'pending' ? row.checkoutUrl : null,
    failureReason: row.failureReason,
    payment,
  });
}
