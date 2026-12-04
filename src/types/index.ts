export type Currency = 'XOF' | 'EUR' | 'USD';

export type UserRole = 'DIRECTOR' | 'BURSAR' | 'CASHIER' | 'ADMIN';

export type PaymentMethod = 
  | 'WAVE' 
  | 'ORANGE_MONEY' 
  | 'MTN_MOMO' 
  | 'ESPECES' 
  | 'CHEQUE' 
  | 'VIREMENT_BANCAIRE'
  | 'CARTE'
  | 'MONEROO'; // Paiement en ligne (Mobile Money / Carte) confirmé par le serveur

export type SchoolLevel = 'MATERNELLE' | 'PRIMAIRE' | 'COLLEGE' | 'LYCEE';

// Montants des frais annexes d'une classe (FCFA). Absents = valeurs par défaut (voir utils/levels.ts)
export interface OptionalFeeAmounts {
  uniform?: number;
  canteen?: number;
  transport?: number;
}

export type PaymentStatus = 'UP_TO_DATE' | 'LATE' | 'CRITICAL' | 'OVERPAID';

export interface SchoolConfig {
  id: string;
  name: string;
  shortName: string;
  motto: string;
  code: string;
  address: string;
  city: string;
  country: string;
  phone: string;
  email: string;
  currency: Currency;
  academicYear: string;
  directorName: string;
  bursarName: string;
  stampText: string;
  logoUrl?: string;
  stampUrl?: string; // Image du cachet officiel imprimée sur les reçus
}

export interface InstallmentDef {
  id: string;
  title: string; // e.g. "Inscription", "Tranche 1", "Tranche 2", "Tranche 3"
  amount: number;
  dueDate: string; // YYYY-MM-DD
  mandatory: boolean;
}

export interface ClassFeePlan {
  classId: string;
  className: string;
  level: SchoolLevel;
  totalTuition: number;
  installments: InstallmentDef[];
  optionalFeeAmounts?: OptionalFeeAmounts;
}

export interface Student {
  id: string;
  matricule: string;
  firstName: string;
  lastName: string;
  gender: 'M' | 'F';
  birthDate: string;
  classId: string;
  className: string;
  level: SchoolLevel;
  avatarUrl?: string;
  guardianName: string;
  guardianRelation: string;
  guardianPhone: string;
  guardianEmail: string;
  discountType?: 'NONE' | 'SCHOLARSHIP_25' | 'SCHOLARSHIP_50' | 'STAFF_CHILD_30' | 'SIBLING_15';
  discountPercentage: number;
  optionalFees: {
    canteen: boolean;
    transport: boolean;
    uniform: boolean;
  };
  enrollmentDate: string;
}

export interface PaymentTransaction {
  id: string;
  receiptNumber: string;
  studentId: string;
  studentName: string;
  studentMatricule: string;
  className: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  cashierName: string;
  timestamp: string; // ISO String
  notes?: string;
  installmentTarget: string; // e.g. "Tranche 1", "Inscription", "Global"
  cashGiven?: number;
  cashReturned?: number;
  // Avis d'annulation : montant négatif, il référence le reçu annulé (voir supabase_roles.sql)
  cancelsPaymentId?: string | null;
  cancelReason?: string | null;
}

// Membre de l'équipe ou invitation en attente (RPC list_school_team)
export interface TeamEntry {
  kind: 'MEMBER' | 'INVITATION';
  refId: string;
  email: string;
  fullName: string;
  role: UserRole;
  since: string;
}

export interface InstallmentStatusItem {
  installment: InstallmentDef;
  amountDue: number;
  amountPaid: number;
  isSettled: boolean;
  isOverdue: boolean;
  daysOverdue: number;
  daysUntilDue: number;
  isDueSoon: boolean;
  isCriticalOverdue: boolean;
  isModerateOverdue: boolean;
}

export interface StudentFinancialSummary {
  student: Student;
  totalDue: number;
  totalPaid: number;
  remainingBalance: number;
  status: PaymentStatus;
  daysLate: number;
  lastPaymentDate?: string;
  installmentsStatus: InstallmentStatusItem[];
  hasDueSoonInstallment?: boolean;
  hasCriticalOverdue?: boolean;
  hasLateOverdue?: boolean;
  dueSoonInstallments?: InstallmentStatusItem[];
  overdueInstallments?: InstallmentStatusItem[];
  criticalOverdueInstallments?: InstallmentStatusItem[];
  lateOverdueInstallments?: InstallmentStatusItem[];
}

// Réponse de GET /api/moneroo/status
export interface OnlinePaymentStatus {
  reference: string;
  status: 'pending' | 'completed' | 'failed';
  amount: number;
  currency: Currency;
  studentName: string;
  className: string;
  installmentTarget: string;
  schoolName: string | null;
  checkoutUrl: string | null;
  failureReason: string | null;
  payment: PaymentTransaction | null;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  avatarUrl?: string;
}

