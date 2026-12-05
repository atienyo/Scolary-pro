import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus, Users, Mail, Trash2, ShieldCheck, Clock, RefreshCw, MessageCircle, Copy } from 'lucide-react';
import { TeamEntry, UserRole } from '../types';
import { supabaseService } from '../services/supabaseService';
import { ROLE_LABELS } from '../utils/permissions';
import { formatDate } from '../utils/formatters';
import { buildInvitationUrl } from '../utils/invitationLink';

interface TeamViewProps {
  schoolId: string | null;
  currentUserId?: string;
}

const ROLE_DESCRIPTIONS: Record<Exclude<UserRole, 'ADMIN'>, string> = {
  DIRECTOR: 'Tous les droits : équipe, paramètres, tarifs, annulation de reçus.',
  BURSAR: 'Grilles tarifaires, élèves, encaissement et annulation de reçus.',
  CASHIER: 'Encaissement, inscription et modification des élèves.',
};

const ASSIGNABLE_ROLES: Exclude<UserRole, 'ADMIN'>[] = ['CASHIER', 'BURSAR', 'DIRECTOR'];

// Message à transmettre soi-même (WhatsApp, copier), en plus de l'e-mail automatique
const buildInviteMessage = (email: string, role: UserRole) =>
  `Bonjour, vous êtes invité(e) comme ${ROLE_LABELS[role]} sur ScolarPay Pro.\n\n` +
  `1. Ouvrez ce lien : ${buildInvitationUrl(window.location.origin, email)}\n` +
  `2. Créez votre compte avec l'adresse ${email} (elle est déjà remplie)\n` +
  `3. Confirmez votre e-mail avec le lien reçu, puis connectez-vous.\n\n` +
  `Vous rejoindrez automatiquement notre établissement.`;

const InviteShareButtons: React.FC<{ email: string; role: UserRole; onCopied: () => void }> = ({ email, role, onCopied }) => {
  const message = buildInviteMessage(email, role);
  return (
    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
      <a
        className="btn btn-outline"
        style={{ padding: '0.4rem 0.7rem', color: '#15803d', borderColor: '#86efac' }}
        href={`https://wa.me/?text=${encodeURIComponent(message)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        <MessageCircle size={15} /> WhatsApp
      </a>
      <button
        type="button"
        className="btn btn-outline"
        style={{ padding: '0.4rem 0.7rem' }}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(message);
            onCopied();
          } catch {
            window.prompt('Copiez ce message :', message);
          }
        }}
      >
        <Copy size={15} /> Copier le message
      </button>
    </div>
  );
};

// Gestion de l'équipe de l'école : réservée au directeur (contrôlé aussi par la base)
export const TeamView: React.FC<TeamViewProps> = ({ schoolId, currentUserId }) => {
  const [team, setTeam] = useState<TeamEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Exclude<UserRole, 'ADMIN'>>('CASHIER');
  const [isSending, setIsSending] = useState(false);

  const loadTeam = useCallback(async () => {
    if (!schoolId) return;
    setIsLoading(true);
    const res = await supabaseService.listTeam(schoolId);
    setIsLoading(false);
    if (res.ok) {
      setTeam(res.team);
      setError(null);
    } else {
      setError(/list_school_team/.test(res.error)
        ? 'Fonction absente : exécutez le script supabase_roles.sql dans Supabase.'
        : res.error);
    }
  }, [schoolId]);

  useEffect(() => {
    // Chargement initial de la liste (appel réseau)
    loadTeam();
  }, [loadTeam]);

  const run = async (action: Promise<{ ok: boolean; error?: string }>, success: string) => {
    const res = await action;
    if (res.ok) {
      setInfo(success);
      setError(null);
      await loadTeam();
    } else {
      setError(res.error || 'Action refusée.');
      setInfo(null);
    }
  };

  // Envoi de l'e-mail d'invitation ; en cas d'échec, WhatsApp et « Copier le message » restent disponibles
  const sendEmail = async (target: string) => {
    if (!schoolId) return;
    const res = await supabaseService.sendInvitationEmail(schoolId, target);
    if (res.sent) {
      setInfo(`Invitation enregistrée et e-mail envoyé à ${target}. Vous pouvez aussi la prévenir par WhatsApp.`);
      setError(null);
    } else {
      setInfo(`Invitation enregistrée pour ${target}, mais l'e-mail n'a pas pu partir${res.notConfigured ? " (envoi d'e-mail non configuré)" : ''}. Prévenez cette personne avec « WhatsApp » ou « Copier le message » ci-dessous.`);
      if (res.error && !res.notConfigured) setError(res.error);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schoolId || !email.trim()) return;
    const target = email.trim().toLowerCase();
    setIsSending(true);
    const res = await supabaseService.inviteMember(schoolId, target, role);
    if (res.ok) {
      await sendEmail(target);
      await loadTeam();
      setEmail('');
    } else {
      setError(res.error || 'Action refusée.');
      setInfo(null);
    }
    setIsSending(false);
  };

  if (!schoolId) {
    return (
      <div className="page-wrapper">
        <div className="card" style={{ padding: '3rem 2rem', textAlign: 'center' }}>
          <Users size={44} style={{ margin: '0 auto 0.75rem', opacity: 0.35, color: 'var(--primary)' }} />
          <h3 style={{ fontSize: '1.2rem', fontWeight: 800, marginBottom: '0.4rem' }}>Équipe indisponible en mode démo</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', maxWidth: '460px', margin: '0 auto' }}>
            Connectez-vous avec un compte en ligne pour inviter votre économe et vos caissiers.
          </p>
        </div>
      </div>
    );
  }

  const members = team.filter((t) => t.kind === 'MEMBER');
  const invitations = team.filter((t) => t.kind === 'INVITATION');

  return (
    <div className="page-wrapper">
      <div className="view-header-flex">
        <div>
          <h1 style={{ fontSize: '1.6rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ShieldCheck size={26} color="var(--primary)" /> Équipe & Accès
          </h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginTop: '0.25rem' }}>
            Invitez votre personnel et choisissez ce que chacun peut faire.
          </p>
        </div>
        <button className="btn btn-outline" onClick={loadTeam} disabled={isLoading}>
          <RefreshCw size={16} /> Actualiser
        </button>
      </div>

      {error && (
        <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', borderRadius: '10px', padding: '0.8rem 1rem', marginBottom: '1rem', fontSize: '0.85rem', fontWeight: 600 }}>
          {error}
        </div>
      )}
      {info && (
        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', borderRadius: '10px', padding: '0.8rem 1rem', marginBottom: '1rem', fontSize: '0.85rem', fontWeight: 600 }}>
          {info}
        </div>
      )}

      {/* Invitation */}
      <div className="card" style={{ marginBottom: '1.25rem' }}>
        <div className="card-header" style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <UserPlus size={18} /> Inviter un membre du personnel
        </div>
        <form className="card-body" onSubmit={handleInvite} style={{ display: 'grid', gap: '0.9rem' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.9rem' }}>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" htmlFor="invite-email">Adresse e-mail</label>
              <input
                id="invite-email"
                type="email"
                required
                maxLength={254}
                className="form-input"
                placeholder="caissier@monecole.ci"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="form-group" style={{ margin: 0 }}>
              <label className="form-label" htmlFor="invite-role">Rôle</label>
              <select
                id="invite-role"
                className="form-input"
                value={role}
                onChange={(e) => setRole(e.target.value as Exclude<UserRole, 'ADMIN'>)}
              >
                {ASSIGNABLE_ROLES.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
            </div>
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{ROLE_DESCRIPTIONS[role]}</div>
          <div>
            <button type="submit" className="btn btn-primary" disabled={isSending || !email.trim()}>
              <Mail size={16} /> {isSending ? 'Envoi…' : 'Inviter et envoyer l\'e-mail'}
            </button>
          </div>
        </form>
      </div>

      {/* Membres */}
      <div className="card" style={{ marginBottom: '1.25rem' }}>
        <div className="card-header" style={{ fontWeight: 800 }}>Membres ({members.length})</div>
        <div className="card-body" style={{ display: 'grid', gap: '0.6rem' }}>
          {isLoading && members.length === 0 && <div style={{ color: 'var(--text-muted)' }}>Chargement…</div>}
          {members.map((m) => {
            const isMe = m.refId === currentUserId;
            return (
              <div key={m.refId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', padding: '0.7rem 0.85rem', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '10px' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{m.fullName || m.email}{isMe && ' (vous)'}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                    {m.email} • depuis le {formatDate(m.since)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <select
                    aria-label={`Rôle de ${m.email}`}
                    className="form-input"
                    style={{ width: 'auto', padding: '0.35rem 0.5rem' }}
                    value={m.role}
                    disabled={isMe}
                    onChange={(e) => run(
                      supabaseService.updateMemberRole(schoolId, m.refId, e.target.value as UserRole),
                      `Rôle de ${m.email} modifié.`
                    )}
                  >
                    {ASSIGNABLE_ROLES.map((r) => (
                      <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                    ))}
                    {m.role === 'ADMIN' && <option value="ADMIN">{ROLE_LABELS.ADMIN}</option>}
                  </select>
                  {!isMe && (
                    <button
                      className="btn btn-danger"
                      style={{ padding: '0.4rem 0.6rem' }}
                      title="Retirer de l'équipe"
                      aria-label={`Retirer ${m.email}`}
                      onClick={() => {
                        if (window.confirm(`Retirer ${m.email} de l'équipe ? Cette personne n'aura plus accès aux données de l'école.`)) {
                          run(supabaseService.removeMember(schoolId, m.refId), `${m.email} a été retiré de l'équipe.`);
                        }
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Invitations en attente */}
      <div className="card">
        <div className="card-header" style={{ fontWeight: 800 }}>Invitations en attente ({invitations.length})</div>
        <div className="card-body" style={{ display: 'grid', gap: '0.6rem' }}>
          {invitations.length === 0 && (
            <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Aucune invitation en attente.</div>
          )}
          {invitations.map((inv) => (
            <div key={inv.refId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', padding: '0.7rem 0.85rem', border: '1px dashed var(--border-color, #cbd5e1)', borderRadius: '10px' }}>
              <div>
                <div style={{ fontWeight: 700, wordBreak: 'break-all' }}>{inv.email}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                  <Clock size={12} /> {ROLE_LABELS[inv.role]} • invité le {formatDate(inv.since)}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: '0.4rem 0.7rem' }}
                  onClick={() => sendEmail(inv.email)}
                >
                  <Mail size={15} /> Renvoyer l'e-mail
                </button>
                <InviteShareButtons
                  email={inv.email}
                  role={inv.role}
                  onCopied={() => { setInfo(`Message pour ${inv.email} copié : collez-le dans un SMS ou un e-mail.`); setError(null); }}
                />
                <button
                  className="btn btn-outline"
                  style={{ padding: '0.4rem 0.7rem' }}
                  onClick={() => run(supabaseService.revokeInvitation(inv.refId), `Invitation de ${inv.email} retirée.`)}
                >
                  Retirer
                </button>
              </div>
            </div>
          ))}
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
            Un e-mail d'invitation part automatiquement ; vous pouvez aussi prévenir la personne par WhatsApp.
            Elle crée son compte avec cette adresse e-mail ; après confirmation de son e-mail,
            elle rejoint automatiquement votre établissement.
          </div>
        </div>
      </div>
    </div>
  );
};
