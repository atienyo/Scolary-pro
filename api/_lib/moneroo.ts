/**
 * Adaptateur Moneroo (côté serveur uniquement — la clé secrète ne doit jamais atteindre le navigateur).
 * Adapté de « izisaas mobile money skills/examples/moneroo.ts ».
 * Doc : https://docs.moneroo.io/
 */
import crypto from 'node:crypto';

const MONEROO_API_URL = 'https://api.moneroo.io';
const FETCH_TIMEOUT_MS = 15_000;

export interface MonerooConfig {
  secretKey: string;
  webhookSecret?: string;
}

export function getMonerooConfig(): MonerooConfig | null {
  const secretKey = process.env.MONEROO_SECRET_KEY?.trim();
  if (!secretKey) return null;
  return {
    secretKey,
    webhookSecret: process.env.MONEROO_WEBHOOK_SECRET?.trim() || undefined,
  };
}

export interface InitiatePaymentParams {
  amount: number;
  currency: string;
  description: string;
  returnUrl: string;
  customerEmail: string;
  customerName?: string;
  customerPhone?: string;
  metadata?: Record<string, string | number | boolean | undefined>;
}

export type InitiatePaymentResult =
  | { ok: true; providerTransactionId: string; checkoutUrl: string }
  | { ok: false; error: string };

export interface VerifiedPayment {
  status: string;
  amount?: number;
  currency?: string;
}

function splitName(full: string | undefined, fallbackEmail: string): { first: string; last: string } {
  const v = (full ?? '').trim();
  if (!v) {
    return { first: fallbackEmail.split('@')[0] || 'Parent', last: '-' };
  }
  const parts = v.split(/\s+/);
  return { first: parts[0], last: parts.slice(1).join(' ') || '-' };
}

async function monerooFetch(path: string, init: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(`${MONEROO_API_URL}${path}`, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export const monerooAdapter = {
  async initiatePayment(params: InitiatePaymentParams, secretKey: string): Promise<InitiatePaymentResult> {
    const { first, last } = splitName(params.customerName, params.customerEmail);

    const body = {
      amount: params.amount,
      currency: params.currency,
      description: params.description.slice(0, 200),
      return_url: params.returnUrl,
      customer: {
        email: params.customerEmail,
        first_name: first,
        last_name: last,
        ...(params.customerPhone ? { phone: params.customerPhone } : {}),
      },
      // Moneroo refuse (422) toute valeur de metadata qui n'est pas une chaîne
      metadata: Object.fromEntries(
        Object.entries(params.metadata ?? {})
          .filter(([, v]) => v !== undefined && v !== null && String(v).length > 0)
          .map(([k, v]) => [k, String(v)]),
      ),
    };

    // Une seule nouvelle tentative en cas d'erreur réseau
    let res: Response | null = null;
    let networkError = '';
    for (let attempt = 0; attempt < 2 && !res; attempt++) {
      try {
        res = await monerooFetch('/v1/payments/initialize', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secretKey}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
      } catch (err) {
        networkError = (err as Error).message;
      }
    }
    if (!res) {
      return { ok: false, error: `Moneroo injoignable : ${networkError}` };
    }

    let parsed: { data?: { id?: string; checkout_url?: string }; message?: string };
    try {
      parsed = (await res.json()) as typeof parsed;
    } catch {
      return { ok: false, error: `Moneroo a répondu ${res.status} (réponse non JSON)` };
    }

    // Un 200 sans id ou sans checkout_url reste un échec
    if (!res.ok || !parsed.data?.id || !parsed.data?.checkout_url) {
      return { ok: false, error: parsed.message || `Moneroo a répondu ${res.status}` };
    }

    return { ok: true, providerTransactionId: parsed.data.id, checkoutUrl: parsed.data.checkout_url };
  },

  /** Re-interroge Moneroo : source de vérité avant d'émettre un reçu. */
  async verifyPayment(paymentId: string, secretKey: string): Promise<VerifiedPayment | null> {
    let res: Response;
    try {
      res = await monerooFetch(`/v1/payments/${encodeURIComponent(paymentId)}/verify`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${secretKey}`, Accept: 'application/json' },
      });
    } catch {
      return null;
    }
    if (!res.ok) return null;

    const json = (await res.json().catch(() => null)) as {
      data?: { status?: string; amount?: number | string; currency?: { code?: string } | string };
    } | null;
    if (!json?.data?.status) return null;

    const { amount, currency } = json.data;
    return {
      status: String(json.data.status).toLowerCase(),
      amount: typeof amount === 'string' ? parseInt(amount, 10) : amount,
      currency: typeof currency === 'string' ? currency : currency?.code,
    };
  },
};

/** HMAC-SHA256 hexadécimal du corps BRUT, comparé en temps constant à X-Moneroo-Signature. */
export function verifyMonerooSignature(rawBody: string, signatureHeader: string | null, secret: string): boolean {
  if (!signatureHeader) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(signatureHeader.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Moneroo ne fournit pas d'identifiant d'événement stable : on hache le corps brut. */
export function computeEventId(rawBody: string): string {
  return `synthetic-${crypto.createHash('sha256').update(rawBody, 'utf8').digest('hex').slice(0, 32)}`;
}

export interface MonerooEvent {
  providerTransactionId: string;
  /** Notre identifiant online_payments.id, renvoyé via metadata.paymentId */
  reference?: string;
  status: 'completed' | 'failed';
  failureReason?: string;
  reportedAmount?: number;
  reportedCurrency?: string;
}

export function parseMonerooEvent(body: unknown): MonerooEvent | null {
  const b = body as { event?: string; data?: Record<string, unknown> } | null;
  if (!b?.event || !b.data) return null;

  const data = b.data;
  const id = typeof data.id === 'string' ? data.id : undefined;
  if (!id) return null;

  const reportedAmount =
    typeof data.amount === 'number' ? data.amount
    : typeof data.amount === 'string' ? parseInt(data.amount, 10)
    : undefined;
  const reportedCurrency =
    typeof data.currency === 'string' ? data.currency : (data.currency as { code?: string } | undefined)?.code;
  const metadata = data.metadata as Record<string, unknown> | undefined;
  const reference = typeof metadata?.paymentId === 'string' ? metadata.paymentId : undefined;

  if (b.event === 'payment.success') {
    return { providerTransactionId: id, reference, status: 'completed', reportedAmount, reportedCurrency };
  }
  if (b.event === 'payment.failed' || b.event === 'payment.cancelled') {
    return {
      providerTransactionId: id,
      reference,
      status: 'failed',
      failureReason: typeof data.status === 'string' ? data.status : b.event,
      reportedAmount,
      reportedCurrency,
    };
  }
  // payment.initiated : informatif, la ligne est déjà « pending »
  return null;
}
