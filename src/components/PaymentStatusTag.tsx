import React from 'react';
import { PaymentTransaction } from '../types';

interface PaymentStatusTagProps {
  payment: PaymentTransaction;
  payments: PaymentTransaction[];
}

// Petite étiquette rouge à côté d'un numéro de reçu : « ANNULÉ » ou « AVIS D'ANNULATION »
export const PaymentStatusTag: React.FC<PaymentStatusTagProps> = ({ payment, payments }) => {
  const isNotice = Boolean(payment.cancelsPaymentId);
  const isCancelled = !isNotice && payments.some((p) => p.cancelsPaymentId === payment.id);
  if (!isNotice && !isCancelled) return null;

  return (
    <span
      title={isNotice ? `Annule le reçu ${payment.reference || ''}` : 'Ce reçu a été annulé'}
      style={{
        marginLeft: '0.4rem',
        fontSize: '0.62rem',
        fontWeight: 800,
        padding: '0.1rem 0.35rem',
        borderRadius: '4px',
        background: '#fee2e2',
        color: '#b91c1c',
        letterSpacing: '0.03em',
        whiteSpace: 'nowrap',
        fontFamily: 'var(--font-body, inherit)',
      }}
    >
      {isNotice ? 'AVIS D\'ANNULATION' : 'ANNULÉ'}
    </span>
  );
};
