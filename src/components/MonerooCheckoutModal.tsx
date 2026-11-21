import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  X,
  Globe,
  Copy,
  ExternalLink,
  LoaderCircle,
  CheckCircle2,
  AlertCircle,
  MessageCircle,
  Receipt,
  ShieldCheck
} from 'lucide-react';
import { Student, SchoolConfig, PaymentTransaction } from '../types';
import { formatCurrency } from '../utils/formatters';
import { monerooService } from '../services/monerooService';
import { notificationService } from '../services/notificationService';

interface MonerooCheckoutModalProps {
  student: Student;
  amount: number;
  installmentTarget: string;
  schoolConfig: SchoolConfig;
  onClose: () => void;
  onPaymentConfirmed: (payment: PaymentTransaction) => void;
  onViewReceipt: (payment: PaymentTransaction) => void;
}

type Phase = 'form' | 'awaiting' | 'completed' | 'failed';

const POLL_INTERVAL_MS = 4000;

export const MonerooCheckoutModal: React.FC<MonerooCheckoutModalProps> = ({
  student,
  amount,
  installmentTarget,
  schoolConfig,
  onClose,
  onPaymentConfirmed,
  onViewReceipt,
}) => {
  const [phase, setPhase] = useState<Phase>('form');
  const [customerEmail, setCustomerEmail] = useState<string>(student.guardianEmail || '');
  const [customerPhone, setCustomerPhone] = useState<string>(student.guardianPhone || '');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [reference, setReference] = useState<string>('');
  const [checkoutUrl, setCheckoutUrl] = useState<string>('');
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  const [linkCopied, setLinkCopied] = useState<boolean>(false);
  const [confirmedPayment, setConfirmedPayment] = useState<PaymentTransaction | null>(null);
  const [failureReason, setFailureReason] = useState<string>('');
  const confirmedRef = useRef<boolean>(false);
  // Ref : un nouveau callback à chaque rendu du parent ne doit pas réinitialiser le polling
  const onPaymentConfirmedRef = useRef(onPaymentConfirmed);
  useEffect(() => {
    onPaymentConfirmedRef.current = onPaymentConfirmed;
  }, [onPaymentConfirmed]);

  const handleGenerateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setIsSubmitting(true);
    const res = await monerooService.createCheckout({
      studentId: student.id,
      amount,
      installmentTarget,
      customerEmail: customerEmail.trim(),
      customerPhone: customerPhone.trim() || undefined,
    });
    setIsSubmitting(false);

    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setReference(res.reference);
    setCheckoutUrl(res.checkoutUrl);
    setPhase('awaiting');
  };

  // QR code du lien de paiement (le parent le scanne au guichet)
  useEffect(() => {
    if (!checkoutUrl) return;
    QRCode.toDataURL(checkoutUrl, { width: 200, margin: 1, color: { dark: '#0f172a', light: '#ffffff' } })
      .then(setQrCodeUrl)
      .catch((err) => console.error('Erreur QR code Moneroo:', err));
  }, [checkoutUrl]);

  // Suivi du statut tant que le parent n'a pas payé
  useEffect(() => {
    if (phase !== 'awaiting' || !reference) return;

    const poll = async () => {
      const status = await monerooService.getStatus(reference);
      if (!status) return;
      if (status.status === 'completed' && status.payment && !confirmedRef.current) {
        confirmedRef.current = true;
        setConfirmedPayment(status.payment);
        setPhase('completed');
        onPaymentConfirmedRef.current(status.payment);
      } else if (status.status === 'failed') {
        setFailureReason(status.failureReason || 'Paiement refusé ou annulé.');
        setPhase('failed');
      }
    };

    const timer = setInterval(poll, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [phase, reference]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(checkoutUrl);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      window.prompt('Copiez le lien de paiement :', checkoutUrl);
    }
  };

  const handleRetry = () => {
    setPhase('form');
    setReference('');
    setCheckoutUrl('');
    setQrCodeUrl('');
    setFailureReason('');
  };

  const actionButtonStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.4rem',
    padding: '0.65rem 0.75rem',
    fontSize: '0.8rem',
    fontWeight: 700,
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
        {/* En-tête */}
        <div style={{
          padding: '1.1rem 1.5rem',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: '#faf5ff'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              background: '#f3e8ff',
              color: '#7c3aed',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <Globe size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#1e293b' }}>
                Paiement en ligne Moneroo
              </h3>
              <p style={{ margin: 0, fontSize: '0.75rem', color: '#64748b' }}>
                Wave • Orange Money • MTN • Moov • Carte bancaire
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '0.25rem', display: 'flex' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Récapitulatif */}
        <div style={{ padding: '1.25rem 1.5rem 0' }}>
          <div style={{
            background: '#f8fafc',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '0.85rem 1rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem'
          }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                {student.lastName} {student.firstName}
              </div>
              <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                {student.className} • {installmentTarget}
              </div>
            </div>
            <div style={{ fontWeight: 900, fontSize: '1.15rem', color: '#7c3aed', whiteSpace: 'nowrap' }}>
              {formatCurrency(amount, schoolConfig.currency)}
            </div>
          </div>
        </div>

        <div style={{ padding: '1.25rem 1.5rem 1.5rem' }}>
          {/* 1. Saisie des coordonnées du payeur */}
          {phase === 'form' && (
            <form onSubmit={handleGenerateLink}>
              {errorMsg && (
                <div style={{
                  padding: '0.75rem 1rem',
                  borderRadius: '8px',
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: '0.82rem',
                  marginBottom: '1rem',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.5rem'
                }}>
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">E-mail du parent / payeur *</label>
                <input
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="parent@exemple.com"
                  className="form-input"
                />
                <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.3rem' }}>
                  Obligatoire pour Moneroo (confirmation de paiement envoyée au payeur).
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Téléphone du payeur (optionnel)</label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="07 08 09 10 11"
                  className="form-input"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="btn btn-primary"
                style={{
                  width: '100%',
                  padding: '0.9rem',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  background: '#7c3aed',
                  opacity: isSubmitting ? 0.7 : 1
                }}
              >
                {isSubmitting
                  ? <LoaderCircle size={18} style={{ animation: 'spin 0.8s linear infinite' }} />
                  : <Globe size={18} />}
                <span>{isSubmitting ? 'Création du lien…' : 'Générer le lien de paiement'}</span>
              </button>
            </form>
          )}

          {/* 2. Lien généré : QR code + partage, en attente du paiement */}
          {phase === 'awaiting' && (
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '0.8rem', color: '#475569', marginBottom: '0.75rem' }}>
                Le parent scanne ce QR code ou reçoit le lien par WhatsApp :
              </div>
              <div style={{
                display: 'inline-flex',
                padding: '0.6rem',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-md)',
                background: '#ffffff',
                minHeight: '200px',
                minWidth: '200px',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                {qrCodeUrl
                  ? <img src={qrCodeUrl} alt="QR code du lien de paiement Moneroo" width={200} height={200} />
                  : <LoaderCircle size={28} color="#94a3b8" style={{ animation: 'spin 0.8s linear infinite' }} />}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', margin: '1rem 0' }}>
                <button type="button" className="btn btn-secondary" style={actionButtonStyle} onClick={() => window.open(checkoutUrl, '_blank')}>
                  <ExternalLink size={15} /> Ouvrir
                </button>
                <button type="button" className="btn btn-secondary" style={actionButtonStyle} onClick={handleCopyLink}>
                  <Copy size={15} /> {linkCopied ? 'Copié ✓' : 'Copier'}
                </button>
                <button
                  type="button"
                  className="btn btn-success"
                  style={actionButtonStyle}
                  onClick={() => notificationService.sendPaymentLinkViaWhatsApp(student, checkoutUrl, amount, installmentTarget, schoolConfig)}
                >
                  <MessageCircle size={15} /> WhatsApp
                </button>
              </div>

              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
                padding: '0.7rem',
                background: '#faf5ff',
                border: '1px solid #e9d5ff',
                borderRadius: 'var(--radius-md)',
                color: '#6b21a8',
                fontSize: '0.8rem',
                fontWeight: 700
              }}>
                <LoaderCircle size={16} style={{ animation: 'spin 0.8s linear infinite' }} />
                <span>En attente du paiement du parent…</span>
              </div>
              <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.6rem' }}>
                Vous pouvez fermer cette fenêtre : la quittance sera enregistrée automatiquement dès confirmation par Moneroo.
              </div>
            </div>
          )}

          {/* 3. Paiement confirmé par le serveur */}
          {phase === 'completed' && confirmedPayment && (
            <div style={{ textAlign: 'center' }}>
              <CheckCircle2 size={48} color="#10b981" style={{ marginBottom: '0.5rem' }} />
              <div style={{ fontWeight: 900, fontSize: '1.1rem', color: '#0f172a' }}>Paiement confirmé !</div>
              <div style={{ fontSize: '0.82rem', color: '#475569', margin: '0.35rem 0 1.25rem' }}>
                Quittance N° <strong>{confirmedPayment.receiptNumber}</strong> enregistrée automatiquement.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" style={actionButtonStyle} onClick={onClose}>
                  Fermer
                </button>
                <button type="button" className="btn btn-primary" style={actionButtonStyle} onClick={() => onViewReceipt(confirmedPayment)}>
                  <Receipt size={15} /> Voir la quittance
                </button>
              </div>
            </div>
          )}

          {/* 4. Échec / annulation */}
          {phase === 'failed' && (
            <div style={{ textAlign: 'center' }}>
              <AlertCircle size={44} color="#dc2626" style={{ marginBottom: '0.5rem' }} />
              <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#0f172a' }}>Paiement non abouti</div>
              <div style={{ fontSize: '0.82rem', color: '#475569', margin: '0.35rem 0 1.25rem' }}>{failureReason}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" style={actionButtonStyle} onClick={onClose}>
                  Fermer
                </button>
                <button type="button" className="btn btn-primary" style={actionButtonStyle} onClick={handleRetry}>
                  Nouveau lien
                </button>
              </div>
            </div>
          )}

          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.35rem',
            marginTop: '1.25rem',
            fontSize: '0.7rem',
            color: '#94a3b8'
          }}>
            <ShieldCheck size={13} />
            <span>Paiement sécurisé par Moneroo — aucune donnée bancaire ne transite par l'école.</span>
          </div>
        </div>
      </div>
    </div>
  );
};
