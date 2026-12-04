/**
 * POST /api/moneroo/webhook
 * URL à coller dans Moneroo → Developers → Webhooks : https://<votre-domaine>/api/moneroo/webhook
 * Étapes : signature (corps brut) → parsing → dédoublonnage → re-vérification API → règlement idempotent.
 */
import { getSupabaseAdmin, json } from '../_lib/supabaseAdmin.js';
import {
  computeEventId,
  getMonerooConfig,
  monerooAdapter,
  parseMonerooEvent,
  verifyMonerooSignature,
} from '../_lib/moneroo.js';
import {
  findOnlinePaymentByProviderId,
  getOnlinePayment,
  settleOnlinePayment,
  type OnlinePaymentRow,
} from '../_lib/onlinePayments.js';

export async function POST(request: Request): Promise<Response> {
  const db = getSupabaseAdmin();
  const moneroo = getMonerooConfig();
  if (!db || !moneroo?.webhookSecret) {
    console.error('[moneroo-webhook] MONEROO_WEBHOOK_SECRET / SUPABASE_SERVICE_ROLE_KEY manquant');
    return json({ error: 'Webhook non configuré' }, 503);
  }

  // Le HMAC porte sur les octets bruts : ne jamais re-sérialiser le JSON parsé
  const rawBody = await request.text();
  if (!verifyMonerooSignature(rawBody, request.headers.get('x-moneroo-signature'), moneroo.webhookSecret)) {
    console.warn('[moneroo-webhook] signature invalide');
    return json({ error: 'Signature invalide' }, 401);
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return json({ received: true, ignored: true });
  }
  const event = parseMonerooEvent(body);
  if (!event) return json({ received: true, ignored: true });

  const eventId = computeEventId(rawBody);
  const { data: already } = await db
    .from('processed_events')
    .select('eventId')
    .eq('provider', 'moneroo')
    .eq('eventId', eventId)
    .maybeSingle();
  if (already) return json({ received: true, deduped: true });

  // Notre référence (metadata.paymentId) d'abord : le webhook peut précéder l'enregistrement du providerTransactionId
  let row: OnlinePaymentRow | null = null;
  if (event.reference) row = await getOnlinePayment(db, event.reference);
  if (!row) row = await findOnlinePaymentByProviderId(db, event.providerTransactionId);
  if (!row) {
    console.warn('[moneroo-webhook] paiement inconnu', { providerTransactionId: event.providerTransactionId });
    return json({ received: true, ignored: true });
  }
  if (row.providerTransactionId && row.providerTransactionId !== event.providerTransactionId) {
    console.error('[moneroo-webhook] transaction ne correspondant pas à la référence', { id: row.id });
    return json({ error: 'Référence incohérente' }, 400);
  }
  row = { ...row, providerTransactionId: row.providerTransactionId ?? event.providerTransactionId };

  // Défense en profondeur : l'API Moneroo fait foi ; à défaut, le webhook signé
  const live = await monerooAdapter.verifyPayment(event.providerTransactionId, moneroo.secretKey);
  const outcome = live ?? {
    status: event.status === 'completed' ? 'success' : 'failed',
    amount: event.reportedAmount,
    currency: event.reportedCurrency,
  };
  if (live && (live.status === 'success') !== (event.status === 'completed')) {
    console.warn('[moneroo-webhook] statut webhook ≠ statut API', { id: row.id, webhook: event.status, api: live.status });
  }

  try {
    const settled = await settleOnlinePayment(db, row, outcome);
    await db.from('processed_events').upsert(
      { provider: 'moneroo', eventId },
      { onConflict: 'provider,eventId', ignoreDuplicates: true },
    );
    console.info('[moneroo-webhook] traité', { id: settled.id, status: settled.status });
    return json({ received: true, status: settled.status });
  } catch (err) {
    // 500 → Moneroo renverra le webhook plus tard
    console.error('[moneroo-webhook] échec du règlement', (err as Error).message);
    return json({ error: 'Erreur de traitement' }, 500);
  }
}
