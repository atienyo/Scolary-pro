import React, { useState, useEffect, useRef } from 'react';
import { 
  Bell, 
  Search, 
  PlusCircle, 
  Clock, 
  Calendar, 
  ShieldCheck, 
  UserCheck, 
  FileSpreadsheet,
  Coins,
  Cloud,
  CloudOff,
  RefreshCw,
  CheckCircle2,
  LogOut,
  KeyRound,
  ChevronDown,
  User,
  Menu,
  BarChart3
} from 'lucide-react';
import { SchoolConfig, UserRole, AuthUser } from '../types';

interface HeaderProps {
  schoolConfig: SchoolConfig;
  currentRole: UserRole;
  currentUser?: AuthUser | null;
  onOpenCashier: () => void;
  onOpenDailyRegister: () => void;
  onOpenCashReport?: () => void;
  onQuickSearch: (query: string) => void;
  onLogout?: () => void;
  onOpenChangePassword?: () => void;
  connectionStatus?: ConnectionStatus;
  onToggleMobileSidebar?: () => void;
}

export type ConnectionStatus = 'online' | 'connecting' | 'offline' | 'demo';

// Badge d'état affiché à côté de l'heure (aucun nom technique visible par l'école)
const CONNECTION_BADGE: Record<ConnectionStatus, { label: string; title: string; color: string; background: string; border: string }> = {
  online: {
    label: 'En ligne',
    title: 'En ligne : les opérations sont enregistrées sur le serveur',
    color: '#065f46', background: '#ecfdf5', border: '#a7f3d0',
  },
  connecting: {
    label: 'Connexion…',
    title: 'Connexion à votre établissement en cours',
    color: '#475569', background: '#f8fafc', border: 'var(--border-color)',
  },
  offline: {
    label: 'Hors ligne',
    title: "Établissement injoignable : vérifiez la connexion Internet puis rechargez la page. N'encaissez pas tant que ce badge est affiché.",
    color: '#b91c1c', background: '#fef2f2', border: '#fecaca',
  },
  demo: {
    label: 'Démo',
    title: 'Mode démo : les données restent sur cet appareil',
    color: 'var(--text-muted)', background: '#f8fafc', border: 'var(--border-color)',
  },
};

export const Header: React.FC<HeaderProps> = ({
  schoolConfig,
  currentRole,
  currentUser,
  onOpenCashier,
  onOpenDailyRegister,
  onOpenCashReport,
  onQuickSearch,
  onLogout,
  onOpenChangePassword,
  connectionStatus = 'demo',
  onToggleMobileSidebar,
}) => {
  const badge = CONNECTION_BADGE[connectionStatus];
  const [time, setTime] = useState<string>('');
  const [dateStr, setDateStr] = useState<string>('');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTime(now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      setDateStr(now.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getRoleBadge = (role: UserRole) => {
    switch (role) {
      case 'DIRECTOR':
        return { label: 'Directeur Général', color: '#6366f1' };
      case 'BURSAR':
        return { label: 'Économe / Intendant', color: '#0ea5e9' };
      case 'CASHIER':
        return { label: 'Guichet Caisse', color: '#10b981' };
      default:
        return { label: 'Administrateur', color: '#3b5bdb' };
    }
  };

  // Le rôle vient de l'école (school_members) : il ne se change pas depuis l'en-tête
  const displayName = currentUser?.fullName || (
    currentRole === 'DIRECTOR' ? schoolConfig.directorName : currentRole === 'BURSAR' ? schoolConfig.bursarName : ''
  ) || currentUser?.email || 'Utilisateur';

  return (
    <header className="header no-print">
      {/* Left: Mobile Toggle & Quick search input */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flex: 1, maxWidth: '420px', minWidth: 0 }}>
        {/* Mobile Hamburger Menu button */}
        {onToggleMobileSidebar && (
          <button
            onClick={onToggleMobileSidebar}
            className="mobile-sidebar-toggle"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '38px',
              height: '38px',
              borderRadius: '8px',
              background: '#f1f5f9',
              border: '1px solid var(--border-color)',
              color: 'var(--text-primary)',
              flexShrink: 0,
              cursor: 'pointer'
            }}
            aria-label="Ouvrir le menu latéral"
          >
            <Menu size={20} />
          </button>
        )}

        <div style={{
          position: 'relative',
          width: '100%',
          display: 'flex',
          alignItems: 'center'
        }}>
          <Search 
            size={16} 
            color="var(--text-muted)" 
            style={{ position: 'absolute', left: '0.75rem' }} 
          />
          <input
            type="text"
            placeholder="Rechercher élève..."
            onChange={(e) => onQuickSearch(e.target.value)}
            style={{
              width: '100%',
              padding: '0.5rem 0.8rem 0.5rem 2.2rem',
              borderRadius: 'var(--radius-full)',
              border: '1px solid var(--border-color)',
              background: '#f8fafc',
              fontSize: '0.825rem',
              transition: 'all 0.2s ease',
            }}
            onFocus={(e) => {
              e.currentTarget.style.background = '#ffffff';
              e.currentTarget.style.borderColor = 'var(--primary)';
              e.currentTarget.style.boxShadow = '0 0 0 3px rgba(59, 91, 219, 0.1)';
            }}
            onBlur={(e) => {
              e.currentTarget.style.background = '#f8fafc';
              e.currentTarget.style.borderColor = 'var(--border-color)';
              e.currentTarget.style.boxShadow = 'none';
            }}
          />
        </div>
      </div>

      {/* Right: Live time, Role Switcher, Quick Actions */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
        {/* Database Status Indicator - Compact on mobile */}
        <div 
          className="header-db-badge"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            background: badge.background,
            border: `1px solid ${badge.border}`,
            borderRadius: 'var(--radius-full)',
            padding: '0.35rem 0.65rem',
            fontSize: '0.75rem',
            fontWeight: 600,
            color: badge.color
          }}
          title={badge.title}
        >
          {connectionStatus === 'online' && <Cloud size={13} color="#10b981" />}
          {connectionStatus === 'connecting' && <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} />}
          {(connectionStatus === 'offline' || connectionStatus === 'demo') && <CloudOff size={13} color={badge.color} />}
          <span className="hide-on-mobile">{badge.label}</span>
          {connectionStatus === 'online' && <CheckCircle2 size={12} color="#10b981" />}
        </div>

        {/* Clock & Date Badge - Hidden on mobile screen */}
        <div 
          className="hide-on-mobile"
          style={{
            alignItems: 'center',
            gap: '0.65rem',
            background: '#f8fafc',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-md)',
            padding: '0.35rem 0.75rem',
            fontSize: '0.78rem',
            color: 'var(--text-secondary)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
            <Calendar size={13} color="var(--primary)" />
            <span style={{ textTransform: 'capitalize' }}>{dateStr}</span>
          </div>
          <span style={{ color: 'var(--border-color)' }}>|</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--text-primary)' }}>
            <Clock size={13} color="#10b981" />
            <span>{time}</span>
          </div>
        </div>

        {/* Arrêté de Caisse journalier - Hidden on small mobile */}
        <button
          onClick={onOpenDailyRegister}
          className="btn btn-secondary hide-on-mobile"
          style={{
            fontSize: '0.8rem',
            padding: '0.45rem 0.75rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem'
          }}
          title="Consulter le journal et l'arrêté de caisse journalier"
        >
          <FileSpreadsheet size={15} color="var(--primary)" />
          <span>Arrêté</span>
        </button>

        {/* Rapport de caisse mensuel / annuel - Hidden on small mobile */}
        {onOpenCashReport && (
          <button
            onClick={onOpenCashReport}
            className="btn btn-secondary hide-on-mobile"
            style={{
              fontSize: '0.8rem',
              padding: '0.45rem 0.75rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem'
            }}
            title="Rapport des encaissements par mois ou par année"
          >
            <BarChart3 size={15} color="var(--primary)" />
            <span>Rapport</span>
          </button>
        )}

        {/* Fast Cashier Button */}
        <button
          onClick={onOpenCashier}
          className="btn btn-primary"
          style={{
            fontSize: '0.8rem',
            padding: '0.45rem 0.8rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.4rem',
            whiteSpace: 'nowrap'
          }}
        >
          <Coins size={15} />
          <span className="hide-on-mobile">Encaissement</span>
        </button>

        {/* User Profile & Menu Area */}
        <div ref={menuRef} style={{ position: 'relative', borderLeft: '1px solid var(--border-color)', paddingLeft: '0.65rem', marginLeft: '0.1rem' }}>
          <button
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.65rem',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '0.25rem 0.4rem',
              borderRadius: '8px',
              transition: 'background 0.2s'
            }}
            onMouseEnter={(e) => e.currentTarget.style.background = '#f1f5f9'}
            onMouseLeave={(e) => e.currentTarget.style.background = 'none'}
          >
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.825rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {displayName}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.35rem' }}>
                <span style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: getRoleBadge(currentRole).color
                }} />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {getRoleBadge(currentRole).label}
                </span>
              </div>
            </div>

            {currentUser?.avatarUrl ? (
              <img
                src={currentUser.avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '2px solid rgba(59, 91, 219, 0.2)',
                  boxShadow: '0 2px 6px rgba(0, 0, 0, 0.08)'
                }}
              />
            ) : (
              <div style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #3b5bdb 0%, #4f46e5 100%)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: '0.85rem'
              }}>
                {displayName.charAt(0).toUpperCase()}
              </div>
            )}

            <ChevronDown size={14} color="#64748b" style={{ transform: isMenuOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
          </button>

          {/* User Dropdown Menu */}
          {isMenuOpen && (
            <div style={{
              position: 'absolute',
              right: 0,
              top: 'calc(100% + 8px)',
              width: '240px',
              background: '#ffffff',
              borderRadius: '12px',
              boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.15), 0 0 0 1px rgba(0, 0, 0, 0.05)',
              padding: '0.5rem',
              zIndex: 100,
              animation: 'fadeIn 0.15s ease-out'
            }}>
              {/* User summary */}
              <div style={{
                padding: '0.75rem 0.85rem',
                borderBottom: '1px solid #f1f5f9',
                marginBottom: '0.35rem'
              }}>
                <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#1e293b' }}>
                  {displayName}
                </div>
                <div style={{ fontSize: '0.75rem', color: '#64748b', wordBreak: 'break-all' }}>
                  {currentUser?.email || schoolConfig.email}
                </div>
                <div style={{
                  display: 'inline-block',
                  marginTop: '0.35rem',
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  color: getRoleBadge(currentRole).color,
                  background: '#f8fafc',
                  padding: '0.2rem 0.5rem',
                  borderRadius: '4px',
                  border: '1px solid #e2e8f0'
                }}>
                  {getRoleBadge(currentRole).label}
                </div>
              </div>

              {/* Option Modifier Mot de passe */}
              {onOpenChangePassword && (
                <button
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenChangePassword();
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    padding: '0.6rem 0.85rem',
                    border: 'none',
                    background: 'none',
                    borderRadius: '8px',
                    fontSize: '0.825rem',
                    fontWeight: 600,
                    color: '#334155',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background 0.15s'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                  onMouseLeave={(e) => e.currentTarget.style.background = 'none'}
                >
                  <KeyRound size={15} color="#4f46e5" />
                  <span>Modifier mot de passe</span>
                </button>
              )}

              {/* Option Déconnexion */}
              {onLogout && (
                <button
                  onClick={() => {
                    setIsMenuOpen(false);
                    onLogout();
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.6rem',
                    padding: '0.6rem 0.85rem',
                    border: 'none',
                    background: 'none',
                    borderRadius: '8px',
                    fontSize: '0.825rem',
                    fontWeight: 600,
                    color: '#dc2626',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background 0.15s',
                    marginTop: '0.2rem',
                    borderTop: '1px solid #f1f5f9'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = '#fef2f2'}
                  onMouseLeave={(e) => e.currentTarget.style.background = 'none'}
                >
                  <LogOut size={15} color="#dc2626" />
                  <span>Se déconnecter</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

