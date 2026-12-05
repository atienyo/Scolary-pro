import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';

// Chargement à la demande : chaque écran et chaque fenêtre est téléchargé seulement quand il s'ouvre.
// La page d'accueil publique n'embarque donc ni l'application, ni le générateur de PDF.
const DashboardView = lazy(() => import('./components/DashboardView').then((m) => ({ default: m.DashboardView })));
const CashierView = lazy(() => import('./components/CashierView').then((m) => ({ default: m.CashierView })));
const StudentsView = lazy(() => import('./components/StudentsView').then((m) => ({ default: m.StudentsView })));
const OverdueView = lazy(() => import('./components/OverdueView').then((m) => ({ default: m.OverdueView })));
const FeeSettingsView = lazy(() => import('./components/FeeSettingsView').then((m) => ({ default: m.FeeSettingsView })));
const SchoolSettingsView = lazy(() => import('./components/SchoolSettingsView').then((m) => ({ default: m.SchoolSettingsView })));
const TeamView = lazy(() => import('./components/TeamView').then((m) => ({ default: m.TeamView })));
const ReceiptModal = lazy(() => import('./components/ReceiptModal').then((m) => ({ default: m.ReceiptModal })));
const DailyRegisterModal = lazy(() => import('./components/DailyRegisterModal').then((m) => ({ default: m.DailyRegisterModal })));
const CashReportModal = lazy(() => import('./components/CashReportModal').then((m) => ({ default: m.CashReportModal })));
const NewStudentModal = lazy(() => import('./components/NewStudentModal').then((m) => ({ default: m.NewStudentModal })));
const ChangePasswordModal = lazy(() => import('./components/ChangePasswordModal').then((m) => ({ default: m.ChangePasswordModal })));
const AuthView = lazy(() => import('./components/AuthView').then((m) => ({ default: m.AuthView })));
const LandingPageView = lazy(() => import('./components/LandingPageView').then((m) => ({ default: m.LandingPageView })));

// Indicateur affiché pendant le téléchargement d'un écran
const ViewLoader: React.FC<{ fullScreen?: boolean }> = ({ fullScreen }) => (
  <div style={{
    minHeight: fullScreen ? '100vh' : '40vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: fullScreen ? '#0f172a' : 'transparent'
  }}>
    <div style={{
      width: '36px',
      height: '36px',
      border: `4px solid ${fullScreen ? 'rgba(255,255,255,0.1)' : 'rgba(99,102,241,0.15)'}`,
      borderTopColor: '#6366f1',
      borderRadius: '50%',
      animation: 'spin 0.8s linear infinite'
    }} />
  </div>
);
import { can, canOpenTab } from './utils/permissions';

import { 
  initialSchoolConfig, 
  initialFeePlans, 
  initialStudents, 
  initialPayments 
} from './data/mockData';
import { 
  SchoolConfig, 
  ClassFeePlan, 
  Student, 
  PaymentTransaction, 
  UserRole,
  AuthUser 
} from './types';
import { calculateStudentFinancials, formatCurrency } from './utils/formatters';
import { supabaseService } from './services/supabaseService';
import { authService } from './services/authService';
import { realtimeService } from './services/realtimeService';
import { storageService } from './services/storageService';
import { readInvitationFromUrl, clearInvitationFromUrl } from './utils/invitationLink';
import { Zap, CheckCircle2, Sparkles, X, LayoutDashboard, DollarSign, Users, AlertTriangle, Menu, Mail, LogOut } from 'lucide-react';

export function App() {
  // Authentication & Public View State
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  // Adresse de l'invitation quand la page est ouverte depuis le lien de l'e-mail (#invitation=…)
  const [pendingInvitation, setPendingInvitation] = useState<string | null>(() => readInvitationFromUrl());
  const [publicView, setPublicView] = useState<'LANDING' | 'LOGIN' | 'SIGNUP'>(() =>
    readInvitationFromUrl() ? 'SIGNUP' : 'LANDING'
  );
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [showChangePassword, setShowChangePassword] = useState<boolean>(false);
  const [liveNotification, setLiveNotification] = useState<{ title: string; subtitle: string; amount?: number } | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState<boolean>(false);
  // Erreur d'enregistrement affichée à l'écran (une écriture ratée ne doit jamais passer inaperçue)
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  // École de l'utilisateur connecté. Null = mode démo / local (rien n'est envoyé à Supabase)
  const [schoolId, setSchoolId] = useState<string | null>(null);
  // Utilisateur pour lequel la recherche de l'école est terminée (sert au badge « Connexion… »)
  const [schoolLookupDoneFor, setSchoolLookupDoneFor] = useState<string | null>(null);

  // Application state with localStorage cache fallbacks
  const [schoolConfig, setSchoolConfig] = useState<SchoolConfig>(() => {
    const saved = localStorage.getItem('scolarpay_school_config');
    return saved ? JSON.parse(saved) : initialSchoolConfig;
  });

  const [feePlans, setFeePlans] = useState<ClassFeePlan[]>(() => {
    const saved = localStorage.getItem('scolarpay_fee_plans');
    return saved ? JSON.parse(saved) : initialFeePlans;
  });

  const [students, setStudents] = useState<Student[]>(() => {
    const saved = localStorage.getItem('scolarpay_students');
    return saved ? JSON.parse(saved) : initialStudents;
  });

  const [payments, setPayments] = useState<PaymentTransaction[]>(() => {
    const saved = localStorage.getItem('scolarpay_payments');
    return saved ? JSON.parse(saved) : initialPayments;
  });

  const [currentTab, setCurrentTab] = useState<string>('dashboard');
  // Rôle dans l'école (school_members), connu après ensure_my_school. Ne se change pas depuis l'interface.
  const [memberRole, setMemberRole] = useState<UserRole | null>(null);
  // En ligne : rôle donné par l'école (le moins de droits tant qu'il n'est pas connu).
  // Démo / local : rôle du compte local.
  const currentRole: UserRole = schoolId ? (memberRole ?? 'CASHIER') : (currentUser?.role ?? 'DIRECTOR');
  
  // Modals state
  const [activeReceipt, setActiveReceipt] = useState<{
    payment: PaymentTransaction;
    remainingBalance: number;
    totalAnnualTuition: number;
  } | null>(null);

  const [showDailyRegister, setShowDailyRegister] = useState<boolean>(false);
  const [showCashReport, setShowCashReport] = useState<boolean>(false);
  const [showNewStudent, setShowNewStudent] = useState<boolean>(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [cashierPreselectedStudentId, setCashierPreselectedStudentId] = useState<string>('');

  // Check initial authentication on mount
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const user = await authService.getCurrentUser();
        if (user) {
          setCurrentUser(user);
        }
      } catch (e) {
        console.error('Erreur vérification auth:', e);
      } finally {
        setIsAuthLoading(false);
      }
    };

    checkAuth();

    // Listen to Supabase auth state changes
    const unsubscribe = authService.onAuthStateChange((user) => {
      setCurrentUser(user);
    });

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  // Lien d'invitation ouvert alors que l'application était déjà chargée
  useEffect(() => {
    const onHashChange = () => {
      const invited = readInvitationFromUrl();
      if (invited) {
        setPendingInvitation(invited);
        setPublicView('SIGNUP');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // La personne invitée est connectée avec la bonne adresse : l'invitation est traitée par ensure_my_school,
  // on retire le lien de la barre d'adresse (à la déconnexion, pendingInvitation est relu depuis l'URL)
  const currentUserEmail = currentUser?.email?.toLowerCase();
  useEffect(() => {
    if (pendingInvitation && currentUserEmail === pendingInvitation) clearInvitationFromUrl();
  }, [pendingInvitation, currentUserEmail]);

  // Rattache l'utilisateur connecté à son école (créée automatiquement au premier login)
  const currentUserId = currentUser?.id;
  useEffect(() => {
    if (!supabaseService.isConfigured() || !currentUserId) {
      setSchoolId(null);
      storageService.setSchool(null);
      return;
    }

    let cancelled = false;
    supabaseService.ensureMySchool().then((membership) => {
      if (cancelled) return;
      setSchoolId(membership?.schoolId ?? null);
      storageService.setSchool(membership?.schoolId ?? null);
      setMemberRole(membership?.role ?? null);
      setSchoolLookupDoneFor(currentUserId);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUserId]);

  // Chargement des données de l'école depuis Supabase
  useEffect(() => {
    if (!schoolId) return;

    const loadRemoteData = async () => {
      try {
        const [remoteConfig, remotePlans, remoteStudents, remotePayments] = await Promise.all([
          supabaseService.getSchoolConfig(schoolId),
          supabaseService.getFeePlans(schoolId),
          supabaseService.getStudents(schoolId),
          supabaseService.getPayments(schoolId)
        ]);

        if (remoteConfig) {
          // Une école toute neuve n'a que son nom : les champs vides reprennent les valeurs par défaut
          const filled = Object.fromEntries(
            Object.entries(remoteConfig).filter(([, value]) => value !== null && value !== undefined)
          );
          setSchoolConfig({ ...initialSchoolConfig, ...filled } as SchoolConfig);
        }
        if (remotePlans !== null) {
          setFeePlans(remotePlans);
        }
        if (remoteStudents !== null) {
          setStudents(remoteStudents);
        }
        if (remotePayments !== null) {
          setPayments(remotePayments);
        }
        if (!remoteConfig || remotePlans === null || remoteStudents === null || remotePayments === null) {
          setErrorNotice('Certaines données de l\'école n\'ont pas pu être chargées. Vérifiez la connexion internet puis rechargez la page.');
        }
      } catch (err) {
        console.error('Erreur synchronisation Supabase:', err);
        setErrorNotice('Impossible de charger les données de l\'école. Vérifiez la connexion internet.');
      }
    };

    loadRemoteData();
  }, [schoolId]);

  // Affiche l'erreur d'une écriture Supabase
  const reportWrite = (action: string) => (result: { ok: boolean; error?: string }) => {
    if (!result.ok) {
      setErrorNotice(`${action} : échec de l'enregistrement en ligne (${result.error || 'erreur inconnue'}). Réessayez.`);
    }
  };

  // Adds a payment already persisted elsewhere (realtime, Moneroo server) without duplicating it
  const mergeIncomingPayment = (newPayment: PaymentTransaction) => {
    setPayments((prev) => {
      if (prev.some((p) => p.id === newPayment.id || p.receiptNumber === newPayment.receiptNumber)) return prev;
      return [newPayment, ...prev];
    });
  };

  // Supabase Realtime Live Subscription (uniquement les événements de l'école connectée)
  useEffect(() => {
    if (!schoolId) return;
    const unsubscribe = realtimeService.subscribe(schoolId, {
      onPaymentInsert: (newPayment) => {
        mergeIncomingPayment(newPayment);
        setLiveNotification({
          // Un avis d'annulation n'est pas un encaissement
          title: newPayment.cancelsPaymentId
            ? `🚫 Reçu ${newPayment.reference || ''} annulé`
            : '⚡ Paiement Encaissé en Temps Réel !',
          subtitle: `${newPayment.studentName} (${newPayment.className}) • ${newPayment.installmentTarget}`,
          amount: newPayment.amount
        });
        setTimeout(() => setLiveNotification(null), 5000);
      },
      onStudentInsert: (newStudent) => {
        setStudents((prev) => {
          if (prev.some((s) => s.id === newStudent.id || s.matricule === newStudent.matricule)) return prev;
          return [newStudent, ...prev];
        });
        setLiveNotification({
          title: '🎓 Nouvelle Inscription Enregistrée',
          subtitle: `${newStudent.lastName} ${newStudent.firstName} (${newStudent.className})`
        });
        setTimeout(() => setLiveNotification(null), 5000);
      },
      // Élève modifié ou supprimé depuis un autre poste
      onStudentUpdate: (updatedStudent) => {
        setStudents((prev) => prev.map((s) => (s.id === updatedStudent.id ? updatedStudent : s)));
      },
      onStudentDelete: (studentId) => {
        setStudents((prev) => prev.filter((s) => s.id !== studentId));
      },
      // Classe créée ou modifiée ailleurs : on l'ajoute si elle n'existe pas encore ici
      onFeePlanUpdate: (updatedPlan) => {
        setFeePlans((prev) =>
          prev.some((p) => p.classId === updatedPlan.classId)
            ? prev.map((p) => (p.classId === updatedPlan.classId ? updatedPlan : p))
            : [...prev, updatedPlan]
        );
      },
      onFeePlanDelete: (classId) => {
        setFeePlans((prev) => prev.filter((p) => p.classId !== classId));
      },
      // Mêmes valeurs par défaut qu'au chargement pour les champs vides
      onSchoolConfigUpdate: (updatedConfig) => {
        const filled = Object.fromEntries(
          Object.entries(updatedConfig).filter(([, value]) => value !== null && value !== undefined)
        );
        setSchoolConfig((prev) => ({ ...initialSchoolConfig, ...prev, ...filled } as SchoolConfig));
      }
    });

    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [schoolId]);

  // Persist state updates to localStorage
  useEffect(() => {
    localStorage.setItem('scolarpay_school_config', JSON.stringify(schoolConfig));
  }, [schoolConfig]);

  useEffect(() => {
    localStorage.setItem('scolarpay_fee_plans', JSON.stringify(feePlans));
  }, [feePlans]);

  useEffect(() => {
    localStorage.setItem('scolarpay_students', JSON.stringify(students));
  }, [students]);

  useEffect(() => {
    localStorage.setItem('scolarpay_payments', JSON.stringify(payments));
  }, [payments]);

  // Onglet affiché : un onglet réservé à un autre rôle retombe sur le tableau de bord
  const visibleTab = canOpenTab(currentRole, currentTab) ? currentTab : 'dashboard';

  // Compute overdue count and critical count for sidebar badges
  const { overdueCount, criticalCount } = useMemo(() => {
    let overdue = 0;
    let critical = 0;
    students.forEach((s) => {
      const fin = calculateStudentFinancials(s, feePlans, payments);
      if (fin.hasCriticalOverdue || fin.status === 'CRITICAL' || (fin.daysLate > 7 && fin.remainingBalance > 0)) {
        critical++;
      }
      if (fin.status === 'LATE' || fin.status === 'CRITICAL' || fin.remainingBalance > 0 || (fin.overdueInstallments && fin.overdueInstallments.length > 0)) {
        overdue++;
      }
    });
    return { overdueCount: overdue, criticalCount: critical };
  }, [students, feePlans, payments]);

  // Active cashier title
  const activeCashierName = useMemo(() => {
    if (currentUser?.fullName) {
      const roleLabel = currentRole === 'DIRECTOR' ? 'Directeur' : currentRole === 'BURSAR' ? 'Économe' : 'Guichet Caisse';
      return `${currentUser.fullName} (${roleLabel})`;
    }
    switch (currentRole) {
      case 'DIRECTOR': return schoolConfig.directorName ? `${schoolConfig.directorName} (Directeur)` : 'Directeur';
      case 'BURSAR': return schoolConfig.bursarName ? `${schoolConfig.bursarName} (Économe)` : 'Économe';
      case 'CASHIER': return 'Guichet Caisse';
      default: return 'Caissier';
    }
  }, [currentUser, currentRole, schoolConfig]);

  // Auth Handlers
  const handleAuthSuccess = (user: AuthUser) => {
    setCurrentUser(user);
  };

  const handleStartDemo = () => {
    const demoUser: AuthUser = {
      id: 'demo-user',
      email: 'directeur.demo@saintjoseph-ci.edu',
      fullName: 'M. KOUASSI Jean-Baptiste',
      role: 'DIRECTOR',
      avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80'
    };
    handleAuthSuccess(demoUser);
  };

  const handleLogout = async () => {
    await authService.signOut();
    // Vide le cache local : le prochain utilisateur de ce navigateur ne doit pas voir les données de cette école
    ['scolarpay_school_config', 'scolarpay_fee_plans', 'scolarpay_students', 'scolarpay_payments'].forEach((key) =>
      localStorage.removeItem(key)
    );
    setSchoolConfig(initialSchoolConfig);
    setFeePlans(initialFeePlans);
    setStudents(initialStudents);
    setPayments(initialPayments);
    setSchoolId(null);
    setMemberRole(null);
    setCurrentUser(null);
    setPendingInvitation(readInvitationFromUrl());
    setPublicView('LANDING');
  };

  // Handlers with Supabase sync
  // Enregistre un paiement du guichet. Renvoie le paiement enregistré (avec son numéro de reçu définitif)
  // ou null si l'enregistrement a échoué : dans ce cas aucun reçu ne doit être remis au parent.
  const handlePaymentSuccess = async (newPayment: PaymentTransaction): Promise<PaymentTransaction | null> => {
    if (!schoolId) {
      setPayments((prev) => [newPayment, ...prev]);
      return newPayment;
    }

    try {
      return await saveCashierPayment(schoolId, newPayment);
    } catch (err) {
      setErrorNotice(`Paiement NON enregistré (${(err as Error).message || 'connexion interrompue'}). Aucun reçu n'a été émis : réessayez.`);
      return null;
    }
  };

  const saveCashierPayment = async (schoolId: string, newPayment: PaymentTransaction): Promise<PaymentTransaction | null> => {
    const numbering = await supabaseService.nextReceiptNumber(schoolId);
    if (!numbering.ok) {
      setErrorNotice(`Paiement NON enregistré : impossible d'obtenir un numéro de reçu (${numbering.error}). Vérifiez la connexion et réessayez.`);
      return null;
    }

    const saved: PaymentTransaction = { ...newPayment, receiptNumber: numbering.receiptNumber };
    const result = await supabaseService.addPayment(schoolId, saved);
    if (!result.ok) {
      setErrorNotice(`Paiement NON enregistré (${result.error}). Aucun reçu n'a été émis : réessayez.`);
      return null;
    }

    setPayments((prev) => (prev.some((p) => p.id === saved.id) ? prev : [saved, ...prev]));
    return saved;
  };

  // Annule un reçu par un avis d'annulation (montant négatif). En ligne, la base vérifie le rôle et attribue le numéro ANN-…
  const handleCancelPayment = async (payment: PaymentTransaction, reason: string): Promise<boolean> => {
    let notice: PaymentTransaction;
    if (schoolId) {
      const res = await supabaseService.cancelPayment(payment.id, reason);
      if (!res.ok) {
        setErrorNotice(`Annulation NON enregistrée : ${res.error}.`);
        return false;
      }
      notice = res.payment;
    } else {
      // Mode démo / local : numéro provisoire
      notice = {
        id: `pay-ann-${crypto.randomUUID()}`,
        receiptNumber: `ANN-${new Date().getFullYear()}-L${Date.now().toString(36).toUpperCase()}`,
        studentId: payment.studentId,
        studentName: payment.studentName,
        studentMatricule: payment.studentMatricule,
        className: payment.className,
        amount: -payment.amount,
        method: payment.method,
        reference: payment.receiptNumber,
        cashierName: activeCashierName,
        timestamp: new Date().toISOString(),
        notes: reason,
        installmentTarget: `Annulation du reçu ${payment.receiptNumber}`,
        cancelsPaymentId: payment.id,
        cancelReason: reason,
      };
    }
    setPayments((prev) => (prev.some((p) => p.id === notice.id) ? prev : [notice, ...prev]));
    return true;
  };

  const handleSaveStudent = (student: Student) => {
    setStudents((prev) => {
      const exists = prev.some((s) => s.id === student.id);
      if (exists) {
        return prev.map((s) => (s.id === student.id ? student : s));
      }
      return [student, ...prev];
    });
    if (schoolId) {
      supabaseService.addOrUpdateStudent(schoolId, student).then(reportWrite('Élève'));
    }
  };

  const handleDeleteStudent = (studentId: string) => {
    setStudents((prev) => prev.filter((s) => s.id !== studentId));
    if (schoolId) {
      supabaseService.deleteStudent(schoolId, studentId).then(reportWrite('Suppression de l\'élève'));
    }
  };

  const handleUpdateSchoolConfig = (newConfig: SchoolConfig) => {
    setSchoolConfig(newConfig);
    if (schoolId) {
      supabaseService.saveSchoolConfig(schoolId, newConfig).then(reportWrite('Paramètres de l\'école'));
    }
  };

  const handleUpdateFeePlans = (newPlans: ClassFeePlan[]) => {
    setFeePlans(newPlans);
    if (schoolId) {
      supabaseService.syncFeePlans(schoolId, newPlans).then(reportWrite('Grilles tarifaires'));
    }
  };

  const handlePayForStudent = (studentId: string) => {
    setCashierPreselectedStudentId(studentId);
    setCurrentTab('cashier');
  };

  const handleViewReceipt = (payment: PaymentTransaction, remaining?: number, total?: number) => {
    const student = students.find((s) => s.id === payment.studentId);
    const fin = student ? calculateStudentFinancials(student, feePlans, payments) : null;
    setActiveReceipt({
      payment,
      remainingBalance: remaining !== undefined ? remaining : (fin?.remainingBalance || 0),
      totalAnnualTuition: total !== undefined ? total : (fin?.totalDue || 380000),
    });
  };

  // If checking session on startup, display loading indicator
  if (isAuthLoading) {
    return (
      <div style={{
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#0f172a',
        color: '#ffffff'
      }}>
        <div style={{
          width: '48px',
          height: '48px',
          border: '4px solid rgba(255,255,255,0.1)',
          borderTopColor: '#6366f1',
          borderRadius: '50%',
          animation: 'spin 0.8s linear infinite',
          marginBottom: '1rem'
        }} />
        <p style={{ fontSize: '0.9rem', color: '#94a3b8' }}>Chargement de ScolarPay Pro...</p>
      </div>
    );
  }

  // If user is not authenticated, show either Landing Page or Auth View
  if (!currentUser) {
    if (publicView === 'LANDING') {
      return (
        <Suspense fallback={<ViewLoader fullScreen />}>
          <LandingPageView
            onStartDemo={handleStartDemo}
            onOpenLogin={() => setPublicView('LOGIN')}
            onOpenSignUp={() => setPublicView('SIGNUP')}
          />
        </Suspense>
      );
    }

    return (
      <Suspense fallback={<ViewLoader fullScreen />}>
        <AuthView
          onAuthSuccess={handleAuthSuccess}
          onBackToHome={() => setPublicView('LANDING')}
          initialTab={publicView === 'SIGNUP' ? 'SIGNUP' : 'LOGIN'}
          invitedEmail={pendingInvitation}
        />
      </Suspense>
    );
  }

  // Lien d'invitation ouvert dans un navigateur où quelqu'un d'autre est connecté (ex. le directeur)
  if (pendingInvitation && currentUserEmail !== pendingInvitation) {
    const dismissInvitation = () => {
      setPendingInvitation(null);
      clearInvitationFromUrl();
    };
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #0f172a 100%)',
        padding: '1.5rem'
      }}>
        <div style={{
          width: '100%',
          maxWidth: '460px',
          background: '#ffffff',
          borderRadius: '20px',
          padding: '2rem',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
          textAlign: 'center'
        }}>
          <div style={{
            width: '52px', height: '52px', borderRadius: '14px', background: '#eef2ff', color: '#4f46e5',
            display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem'
          }}>
            <Mail size={26} />
          </div>
          <h2 style={{ margin: '0 0 0.75rem', fontSize: '1.2rem', fontWeight: 800, color: '#1e293b' }}>
            Cette invitation n'est pas pour ce compte
          </h2>
          <p style={{ margin: '0 0 0.5rem', fontSize: '0.9rem', color: '#334155', lineHeight: 1.5 }}>
            L'invitation est destinée à <strong>{pendingInvitation}</strong>.
          </p>
          <p style={{ margin: '0 0 1.5rem', fontSize: '0.9rem', color: '#334155', lineHeight: 1.5 }}>
            Ce navigateur est connecté avec <strong>{currentUser.email}</strong>.
            Déconnectez-vous pour que la personne invitée crée son compte.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', justifyContent: 'center', marginBottom: '0.75rem' }}
            onClick={async () => {
              await handleLogout();
              setPublicView('SIGNUP');
            }}
          >
            <LogOut size={17} />
            <span>Me déconnecter et créer le compte invité</span>
          </button>
          <button
            type="button"
            className="btn btn-outline"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={dismissInvitation}
          >
            Rester connecté avec {currentUser.email}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      {/* Mobile Sidebar Backdrop Overlay */}
      <div 
        className={`sidebar-backdrop ${isMobileSidebarOpen ? 'active' : ''}`} 
        onClick={() => setIsMobileSidebarOpen(false)} 
        aria-hidden="true"
      />

      {/* Sidebar Navigation (Desktop Static & Mobile Off-canvas Drawer) */}
      <Sidebar
        currentRole={currentRole}
        currentTab={visibleTab}
        setCurrentTab={setCurrentTab}
        schoolConfig={schoolConfig}
        overdueCount={overdueCount}
        criticalCount={criticalCount}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      {/* Main App Canvas */}
      <main className="main-content">
        <Header
          schoolConfig={schoolConfig}
          currentRole={currentRole}
          currentUser={currentUser}
          connectionStatus={
            schoolId ? 'online'
            // Démo (bouton « Tester la démo », id 'demo-user') ou application sans serveur configuré
            : !supabaseService.isConfigured() || currentUser.id === 'demo-user' ? 'demo'
            : schoolLookupDoneFor === currentUser.id ? 'offline'
            : 'connecting'
          }
          onToggleMobileSidebar={() => setIsMobileSidebarOpen(prev => !prev)}
          onOpenCashier={() => setCurrentTab('cashier')}
          onOpenDailyRegister={() => setShowDailyRegister(true)}
          onOpenCashReport={() => setShowCashReport(true)}
          onQuickSearch={(query) => {
            if (query.trim()) {
              setCurrentTab('students');
            }
          }}
          onLogout={handleLogout}
          onOpenChangePassword={() => setShowChangePassword(true)}
        />

        {/* Dynamic View Router */}
        <Suspense fallback={<ViewLoader />}>
        {visibleTab === 'dashboard' && (
          <DashboardView
            students={students}
            feePlans={feePlans}
            payments={payments}
            schoolConfig={schoolConfig}
            onNavigateToTab={setCurrentTab}
            onViewReceipt={handleViewReceipt}
          />
        )}

        {visibleTab === 'cashier' && (
          <CashierView
            students={students}
            feePlans={feePlans}
            payments={payments}
            schoolConfig={schoolConfig}
            activeCashierName={activeCashierName}
            initialStudentId={cashierPreselectedStudentId}
            onPaymentSuccess={handlePaymentSuccess}
            onRemotePaymentReceived={mergeIncomingPayment}
            onViewReceipt={(p, rem, tot) => handleViewReceipt(p, rem, tot)}
            onOpenDailyRegister={() => setShowDailyRegister(true)}
          />
        )}

        {visibleTab === 'students' && (
          <StudentsView
            students={students}
            feePlans={feePlans}
            payments={payments}
            schoolConfig={schoolConfig}
            onOpenNewStudent={() => {
              setEditingStudent(null);
              setShowNewStudent(true);
            }}
            onEditStudent={(student) => {
              setEditingStudent(student);
            }}
            onDeleteStudent={can(currentRole, 'DELETE_STUDENT') ? handleDeleteStudent : undefined}
            onPayForStudent={handlePayForStudent}
            onViewReceipt={(p, rem, tot) => handleViewReceipt(p, rem, tot)}
          />
        )}

        {(visibleTab === 'overdue' || visibleTab === 'overdue-critical') && (
          <OverdueView
            students={students}
            feePlans={feePlans}
            payments={payments}
            schoolConfig={schoolConfig}
            initialFilter={visibleTab === 'overdue-critical' ? 'CRITICAL_7' : 'ALL_UNPAID'}
            onPayForStudent={handlePayForStudent}
          />
        )}

        {visibleTab === 'fees' && (
          <FeeSettingsView
            feePlans={feePlans}
            schoolConfig={schoolConfig}
            onUpdateFeePlans={handleUpdateFeePlans}
          />
        )}

        {visibleTab === 'settings' && (
          <SchoolSettingsView
            schoolConfig={schoolConfig}
            onUpdateSchoolConfig={handleUpdateSchoolConfig}
          />
        )}

        {visibleTab === 'team' && (
          <TeamView schoolId={schoolId} currentUserId={currentUser.id} />
        )}
        </Suspense>
      </main>

      {/* Mobile Bottom Navigation Bar (Phones & Tablets) */}
      <nav className="mobile-bottom-nav no-print" aria-label="Navigation mobile">
        <button
          className={`mobile-nav-item ${visibleTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => {
            setCurrentTab('dashboard');
            setIsMobileSidebarOpen(false);
          }}
        >
          <div className="nav-icon-wrapper">
            <LayoutDashboard size={18} />
          </div>
          <span>Accueil</span>
        </button>

        <button
          className={`mobile-nav-item ${visibleTab === 'cashier' ? 'active' : ''}`}
          onClick={() => {
            setCurrentTab('cashier');
            setIsMobileSidebarOpen(false);
          }}
        >
          <div className="nav-icon-wrapper">
            <DollarSign size={18} />
          </div>
          <span>Caisse</span>
        </button>

        <button
          className={`mobile-nav-item ${visibleTab === 'students' ? 'active' : ''}`}
          onClick={() => {
            setCurrentTab('students');
            setIsMobileSidebarOpen(false);
          }}
        >
          <div className="nav-icon-wrapper">
            <Users size={18} />
          </div>
          <span>Élèves</span>
        </button>

        <button
          className={`mobile-nav-item ${visibleTab === 'overdue' ? 'active' : ''}`}
          onClick={() => {
            setCurrentTab('overdue');
            setIsMobileSidebarOpen(false);
          }}
        >
          <div className="nav-icon-wrapper">
            <AlertTriangle size={18} />
          </div>
          <span>Impayés</span>
          {overdueCount > 0 && (
            <span className="mobile-nav-badge">{overdueCount}</span>
          )}
        </button>

        <button
          className={`mobile-nav-item ${isMobileSidebarOpen || currentTab === 'fees' || currentTab === 'settings' ? 'active' : ''}`}
          onClick={() => setIsMobileSidebarOpen(prev => !prev)}
        >
          <div className="nav-icon-wrapper">
            <Menu size={18} />
          </div>
          <span>Menu</span>
        </button>
      </nav>

      <Suspense fallback={null}>
      {/* Official Receipt Modal */}
      {activeReceipt && (
        <ReceiptModal
          payment={activeReceipt.payment}
          schoolConfig={schoolConfig}
          remainingBalance={activeReceipt.remainingBalance}
          totalAnnualTuition={activeReceipt.totalAnnualTuition}
          cancellation={payments.find((p) => p.cancelsPaymentId === activeReceipt.payment.id) || null}
          onCancelPayment={can(currentRole, 'CANCEL_RECEIPT') ? handleCancelPayment : undefined}
          onClose={() => setActiveReceipt(null)}
        />
      )}

      {/* Daily Cash Register Modal */}
      {showDailyRegister && (
        <DailyRegisterModal
          payments={payments}
          schoolConfig={schoolConfig}
          cashierName={activeCashierName}
          onClose={() => setShowDailyRegister(false)}
          onOpenCashReport={() => {
            setShowDailyRegister(false);
            setShowCashReport(true);
          }}
        />
      )}

      {/* Rapport de caisse mensuel / annuel */}
      {showCashReport && (
        <CashReportModal
          payments={payments}
          schoolConfig={schoolConfig}
          cashierName={activeCashierName}
          onClose={() => setShowCashReport(false)}
        />
      )}

      {/* Student Enrollment / Edit Modal */}
      {(showNewStudent || editingStudent) && (
        <NewStudentModal
          initialStudent={editingStudent}
          feePlans={feePlans}
          schoolConfig={schoolConfig}
          onClose={() => {
            setShowNewStudent(false);
            setEditingStudent(null);
          }}
          onSaveStudent={handleSaveStudent}
        />
      )}

      {/* Change Password Modal */}
      {showChangePassword && (
        <ChangePasswordModal
          userEmail={currentUser.email}
          onClose={() => setShowChangePassword(false)}
        />
      )}
      </Suspense>

      {/* Erreur d'enregistrement : reste affichée jusqu'à fermeture */}
      {errorNotice && (
        <div role="alert" style={{
          position: 'fixed',
          top: '1rem',
          right: '1rem',
          left: '1rem',
          zIndex: 100000,
          background: '#7f1d1d',
          color: '#ffffff',
          borderRadius: '14px',
          padding: '0.9rem 1.1rem',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.3)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '0.75rem',
          maxWidth: '560px',
          margin: '0 auto'
        }}>
          <AlertTriangle size={20} color="#fecaca" style={{ flexShrink: 0, marginTop: '0.1rem' }} />
          <div style={{ flex: 1, fontSize: '0.85rem', lineHeight: 1.45 }}>{errorNotice}</div>
          <button
            onClick={() => setErrorNotice(null)}
            aria-label="Fermer"
            style={{ background: 'none', border: 'none', color: '#fecaca', cursor: 'pointer', padding: '0.1rem' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Floating Live Realtime Notification Toast */}
      {liveNotification && (
        <div style={{
          position: 'fixed',
          bottom: '5rem',
          right: '1rem',
          left: '1rem',
          zIndex: 99999,
          background: 'linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%)',
          color: '#ffffff',
          borderRadius: '16px',
          padding: '1rem 1.25rem',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(99, 102, 241, 0.4)',
          display: 'flex',
          alignItems: 'center',
          gap: '1rem',
          maxWidth: '420px',
          margin: '0 auto',
          animation: 'fadeIn 0.3s ease-out'
        }}>
          <div style={{
            width: '40px',
            height: '40px',
            borderRadius: '12px',
            background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}>
            <Zap size={20} color="#facc15" />
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>{liveNotification.title}</span>
            </div>
            <div style={{ fontSize: '0.75rem', color: '#cbd5e1', marginTop: '0.15rem', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
              {liveNotification.subtitle}
            </div>
            {liveNotification.amount !== undefined && (
              <div style={{ fontSize: '0.85rem', fontWeight: 800, color: '#34d399', marginTop: '0.2rem' }}>
                + {formatCurrency(liveNotification.amount, schoolConfig.currency)}
              </div>
            )}
          </div>

          <button
            onClick={() => setLiveNotification(null)}
            style={{
              background: 'none',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: '0.2rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

export default App;

