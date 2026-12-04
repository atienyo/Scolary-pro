import type { SupabaseClient } from '@supabase/supabase-js';
import type { VerifiedPayment } from './moneroo.js';

export type OnlinePaymentStatus = 'pending' | 'completed' | 'failed';

export interface OnlinePaymentRow {
  id: string;
  provider: string;
  status: OnlinePaymentStatus;
  school_id: string | null;
  studentId: string;
  studentName: string;
  studentMatricule: string;
  className: string;
  amount: number;
  currency: string;
  installmentTarget: string;
  customerEmail: string | null;
  customerPhone: string | null;
  initiatedBy: string | null;
  schoolName: string | null;
  providerTransactionId: string | null;
  checkoutUrl: string | null;
  paymentId: string | null;
  failureReason: string | null;
  created_at: string;
  completedAt: string | null;
}

const SUCCESS_STATUSES = new Set(['success', 'succeeded']);
const FAILED_STATUSES = new Set(['failed', 'cancelled', 'canceled', 'expired']);

export async function getOnlinePayment(db: SupabaseClient, id: string): Promise<OnlinePaymentRow | null> {
  const { data, error } = await db.from('online_payments').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(`Lecture online_payments : ${error.message}`);
  return data as OnlinePaymentRow | null;
}

export async function findOnlinePaymentByProviderId(db: SupabaseClient, providerTransactionId: string): Promise<OnlinePaymentRow | null> {
  const { data, error } = await db
    .from('online_payments')
    .select('*')
    .eq('providerTransactionId', providerTransactionId)
    .maybeSingle();
  if (error) throw new Error(`Lecture online_payments : ${error.message}`);
  return data as OnlinePaymentRow | null;
}

/** Quittance déterministe : même ligne → même id et même numéro, donc aucune double écriture possible. */
function buildPaymentRecord(row: OnlinePaymentRow) {
  const shortRef = row.id.replace(/-/g, '').slice(0, 10).toUpperCase();
  return {
    id: `pay-mnr-${row.id}`,
    receiptNumber: `REC-MNR-${shortRef}`,
    school_id: row.school_id,
    studentId: row.studentId,
    studentName: row.studentName,
    studentMatricule: row.studentMatricule,
    className: row.className,
    amount: Number(row.amount),
    method: 'MONEROO',
    reference: row.providerTransactionId ?? undefined,
    cashierName: 'Paiement en ligne (Moneroo)',
    timestamp: new Date().toISOString(),
    notes: row.initiatedBy ? `Lien de paiement généré par ${row.initiatedBy}` : 'Payé en ligne via Moneroo',
    installmentTarget: row.installmentTarget,
  };
}

async function markFailed(db: SupabaseClient, row: OnlinePaymentRow, reason: string): Promise<OnlinePaymentRow> {
  const { data } = await db
    .from('online_payments')
    .update({ status: 'failed', failureReason: reason })
    .eq('id', row.id)
    .eq('status', 'pending')
    .select()
    .maybeSingle();
  return (data as OnlinePaymentRow | null) ?? (await getOnlinePayment(db, row.id)) ?? row;
}

/**
 * Applique le statut confirmé par Moneroo à une ligne « pending ».
 * Idempotent : appelable par le webhook ET par le polling de statut, même en parallèle.
 * `outcome` doit provenir de verifyPayment (ou d'un webhook signé si l'API est indisponible).
 */
export async function settleOnlinePayment(
  db: SupabaseClient,
  row: OnlinePaymentRow,
  outcome: VerifiedPayment,
): Promise<OnlinePaymentRow> {
  if (row.status !== 'pending') return row;

  if (FAILED_STATUSES.has(outcome.status)) {
    return markFailed(db, row, `Paiement ${outcome.status} chez Moneroo`);
  }
  if (!SUCCESS_STATUSES.has(outcome.status)) {
    return row; // toujours en attente côté Moneroo
  }

  // Sans montant confirmé on ne peut pas valider : on laisse « pending », le prochain appel réessaiera
  if (outcome.amount === undefined || Number.isNaN(outcome.amount)) return row;

  if (Number(outcome.amount) !== Number(row.amount)) {
    console.error('[moneroo] montant incohérent', { id: row.id, attendu: row.amount, recu: outcome.amount });
    return markFailed(db, row, `Montant incohérent : attendu ${row.amount}, confirmé ${outcome.amount}. À vérifier dans le tableau de bord Moneroo.`);
  }
  if (outcome.currency && outcome.currency.toUpperCase() !== row.currency.toUpperCase()) {
    console.error('[moneroo] devise incohérente', { id: row.id, attendu: row.currency, recu: outcome.currency });
    return markFailed(db, row, `Devise incohérente : attendu ${row.currency}, confirmé ${outcome.currency}.`);
  }

  // Sans école, la quittance ne peut pas être rangée : on laisse « pending » pour traitement manuel
  if (!row.school_id) {
    console.error('[moneroo] paiement sans école', { id: row.id });
    return row;
  }

  // 1. Quittance d'abord (ON CONFLICT DO NOTHING) : si l'étape 2 échoue, un nouvel appel la rejouera sans doublon
  const payment = buildPaymentRecord(row);
  const { error: insertError } = await db
    .from('payments')
    .upsert(payment, { onConflict: 'id', ignoreDuplicates: true });
  if (insertError) throw new Error(`Insertion payments : ${insertError.message}`);

  // 2. Transition pending → completed gardée par le WHERE
  const { data } = await db
    .from('online_payments')
    .update({ status: 'completed', paymentId: payment.id, completedAt: new Date().toISOString() })
    .eq('id', row.id)
    .eq('status', 'pending')
    .select()
    .maybeSingle();

  return (data as OnlinePaymentRow | null) ?? (await getOnlinePayment(db, row.id)) ?? row;
}
