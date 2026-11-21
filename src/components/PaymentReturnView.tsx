import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, LoaderCircle, ShieldCheck, Clock } from 'lucide-react';
import { OnlinePaymentStatus } from '../types';
import { formatCurrency, formatDate } from '../utils/formatters';
import { monerooService } from '../services/monerooService';

const POLL_INTERVAL_MS = 3000;
const MAX_POLLS = 40; // ~2 minutes

/**
 * Page publique affichée au parent après le paiement Moneroo (/paiement/retour?ref=...).
 * Les paramètres ajoutés par Moneroo (paymentStatus…) ne font pas foi : seul le serveur confirme.
 */
export const PaymentReturnView: React.FC = () => {
  const reference = new URLSearchParams(window.location.search).get('ref') || '';
  const [status, setStatus] = useState<OnlinePaymentStatus | null>(null);
  const [notFound, setNotFound] = useState<boolean>(false);
  const [pollCount, setPollCount] = useState<number>(0);

  useEffect(() => {
    if (!reference) return;

    let polls = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const poll = async () => {
      const res = await monerooService.getStatus(reference);
      if (cancelled) return;
      polls += 1;
      setPollCount(polls);
      if (res) setStatus(res);
      else if (polls === 1) setNotFound(true);

      if ((!res || res.status === 'pending') && polls < MAX_POLLS) {
        timer = setTimeout(poll, POLL_INTERVAL_MS);
      }
    };

    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [reference]);

  const isPending = !status || status.status === 'pending';
  const timedOut = isPending && pollCount >= MAX_POLLS;

  let icon: React.ReactNode;
  let title: string;
  let message: string;

  if ((notFound || !reference) && !status) {
    icon = <AlertCircle size={56} color="#dc2626" />;
    title = 'Paiement introuvable';
    message = "Ce lien de suivi n'est pas valide. Si vous avez été débité, contactez le service de la caisse de l'établissement.";
  } else if (status?.status === 'completed') {
    icon = <CheckCircle2 size={56} color="#10b981" />;
    title = 'Paiement confirmé';
    message = "Merci ! Votre paiement a bien été reçu par l'établissement. Votre reçu officiel a été émis automatiquement.";
  } else if (status?.status === 'failed') {
    icon = <AlertCircle size={56} color="#dc2626" />;
    title = 'Paiement non abouti';
    message = status.failureReason || "Le paiement a été refusé ou annulé. Aucun montant n'a été validé.";
  } else if (timedOut) {
    icon = <Clock size={56} color="#d97706" />;
    title = 'Confirmation en cours';
    message = "Moneroo n'a pas encore confirmé votre paiement. Il sera enregistré automatiquement dès confirmation ; vous pouvez fermer cette page.";
  } else {
    icon = <LoaderCircle size={56} color="#7c3aed" style={{ animation: 'spin 0.8s linear infinite' }} />;
    title = 'Vérification du paiement…';
    message = 'Nous attendons la confirmation de Moneroo. Merci de ne pas fermer cette page.';
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--bg-app)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '1rem',
      fontFamily: 'var(--font-body)'
    }}>
      <div style={{
        background: '#ffffff',
        borderRadius: 'var(--radius-xl)',
        boxShadow: 'var(--shadow-xl)',
        width: '100%',
        maxWidth: '440px',
        padding: '2rem 1.5rem',
        textAlign: 'center'
      }}>
        {status?.schoolName && (
          <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '1.25rem' }}>
            {status.schoolName}
          </div>
        )}

        <div style={{ marginBottom: '0.75rem' }}>{icon}</div>
        <h1 style={{ fontSize: '1.35rem', fontWeight: 900, color: '#0f172a', margin: '0 0 0.5rem' }}>{title}</h1>
        <p style={{ fontSize: '0.9rem', color: '#475569', margin: 0, lineHeight: 1.5 }}>{message}</p>

        {status && (
          <div style={{
            marginTop: '1.5rem',
            background: '#f8fafc',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '1rem',
            textAlign: 'left',
            fontSize: '0.85rem',
            color: '#334155',
            display: 'grid',
            gap: '0.45rem'
          }}>
            <Row label="Élève" value={`${status.studentName} (${status.className})`} />
            <Row label="Motif" value={status.installmentTarget} />
            <Row label="Montant" value={formatCurrency(status.amount, status.currency)} strong />
            {status.payment && (
              <>
                <Row label="N° de reçu" value={status.payment.receiptNumber} strong />
                <Row label="Date" value={formatDate(status.payment.timestamp, true)} />
              </>
            )}
          </div>
        )}

        {status?.status === 'pending' && timedOut && status.checkoutUrl && (
          <a
            href={status.checkoutUrl}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', marginTop: '1.25rem', textDecoration: 'none' }}
          >
            Reprendre le paiement
          </a>
        )}

        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.35rem',
          marginTop: '1.5rem',
          fontSize: '0.72rem',
          color: '#94a3b8'
        }}>
          <ShieldCheck size={13} />
          <span>Paiement sécurisé par Moneroo • ScolarPay Pro</span>
        </div>
      </div>
    </div>
  );
};

const Row: React.FC<{ label: string; value: string; strong?: boolean }> = ({ label, value, strong }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
    <span style={{ color: '#64748b' }}>{label}</span>
    <span style={{ fontWeight: strong ? 800 : 600, textAlign: 'right' }}>{value}</span>
  </div>
);
