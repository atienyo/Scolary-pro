import { PaymentTransaction, Student, ClassFeePlan, SchoolConfig } from '../types';
import { calculateStudentFinancials, formatPaymentMethod } from './formatters';
import { getLevelLabel } from './levels';

function downloadCSV(csvContent: string, fileName: string) {
  // UTF-8 BOM so Excel opens accents (é, è, à) properly
  const blob = new Blob(['﻿' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Cellule CSV sûre pour Excel :
 * - un nombre reste un nombre ;
 * - un texte est entre guillemets, ses guillemets sont doublés ;
 * - un texte qui commence par = + - @ (ou tabulation / retour) est préfixé d'une apostrophe,
 *   sinon Excel l'exécuterait comme une formule (injection de formule CSV).
 */
function cell(value: string | number | null | undefined): string {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = value ?? '';
  // Un numéro de téléphone (« +225 07 08… ») ne contient que des chiffres : pas de danger, on le laisse intact
  const looksLikePhoneOrNumber = /^[+-]?[\d\s().]+$/.test(text);
  if (/^[=+\-@\t\r]/.test(text) && !looksLikePhoneOrNumber) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function toCSV(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return [headers.map(cell).join(';'), ...rows.map((r) => r.map(cell).join(';'))].join('\r\n');
}

// Une ligne du rapport de caisse (un jour ou un mois)
export interface CashReportRow {
  label: string;
  count: number;
  cash: number;
  mobileMoney: number;
  bank: number;
  total: number;
}

export const exportUtils = {
  // Export du Rapport de Caisse mensuel / annuel
  exportCashReportToCSV(periodTitle: string, rows: CashReportRow[], totals: CashReportRow, schoolConfig: SchoolConfig) {
    const cur = schoolConfig.currency;
    const headers = ['Période', 'Nb encaissements', `Espèces (${cur})`, `Mobile Money (${cur})`, `Banque (${cur})`, `Total (${cur})`];
    const toRow = (r: CashReportRow) => [r.label, r.count, r.cash, r.mobileMoney, r.bank, r.total];

    const csvContent = [
      cell(`Rapport de caisse - ${periodTitle}`),
      toCSV(headers, [...rows.map(toRow), toRow(totals)])
    ].join('\r\n');

    const safeTitle = periodTitle.replace(/[^a-zA-Z0-9-]+/g, '_');
    downloadCSV(csvContent, `Rapport_Caisse_${schoolConfig.code}_${safeTitle}.csv`);
  },

  // Export du Journal des Paiements
  exportPaymentsToCSV(payments: PaymentTransaction[], schoolConfig: SchoolConfig) {
    const headers = [
      'N° Reçu',
      'Date & Heure',
      'Matricule',
      'Nom de l\'Élève',
      'Classe',
      'Motif / Tranche',
      'Montant (' + schoolConfig.currency + ')',
      'Mode de Paiement',
      'Référence Transaction',
      'Caissier'
    ];

    const rows = payments.map((p) => [
      p.receiptNumber,
      new Date(p.timestamp).toLocaleString('fr-FR'),
      p.studentMatricule,
      p.studentName,
      p.className,
      p.installmentTarget,
      p.amount,
      formatPaymentMethod(p.method),
      p.reference || 'ESPÈCES',
      p.cashierName
    ]);

    const dateStr = new Date().toISOString().slice(0, 10);
    downloadCSV(toCSV(headers, rows), `Journal_Paiements_${schoolConfig.code}_${dateStr}.csv`);
  },

  // Export de la Situation Financière des Élèves
  exportStudentsToCSV(
    students: Student[],
    feePlans: ClassFeePlan[],
    payments: PaymentTransaction[],
    schoolConfig: SchoolConfig
  ) {
    const headers = [
      'Matricule',
      'Nom',
      'Prénoms',
      'Classe',
      'Cycle',
      'Nom du Tuteur',
      'Téléphone Tuteur',
      'Total Scolarité Dû (' + schoolConfig.currency + ')',
      'Montant Payé (' + schoolConfig.currency + ')',
      'Solde Restant (' + schoolConfig.currency + ')',
      'Statut Financier',
      'Jours de Retard'
    ];

    const rows = students.map((s) => {
      const fin = calculateStudentFinancials(s, feePlans, payments);
      const statusLabel =
        fin.status === 'UP_TO_DATE' ? 'À jour' :
        fin.status === 'LATE' ? 'En retard' :
        fin.status === 'CRITICAL' ? 'Critique' : 'Trop-perçu';

      return [
        s.matricule,
        s.lastName,
        s.firstName,
        s.className,
        getLevelLabel(s.level),
        s.guardianName,
        s.guardianPhone,
        fin.totalDue,
        fin.totalPaid,
        fin.remainingBalance,
        statusLabel,
        fin.daysLate
      ];
    });

    const dateStr = new Date().toISOString().slice(0, 10);
    downloadCSV(toCSV(headers, rows), `Situation_Eleves_${schoolConfig.code}_${dateStr}.csv`);
  },

  // Export des Impayés et Relances
  exportOverdueToCSV(
    overdueStudents: Student[],
    feePlans: ClassFeePlan[],
    payments: PaymentTransaction[],
    schoolConfig: SchoolConfig
  ) {
    const headers = [
      'Matricule',
      'Élève',
      'Classe',
      'Tuteur Légal',
      'Téléphone (Relance)',
      'Email Tuteur',
      'Solde Restant Dû (' + schoolConfig.currency + ')',
      'Niveau d\'Alerte',
      'Jours de Retard'
    ];

    const rows = overdueStudents.map((s) => {
      const fin = calculateStudentFinancials(s, feePlans, payments);
      return [
        s.matricule,
        `${s.lastName} ${s.firstName}`,
        s.className,
        s.guardianName,
        s.guardianPhone,
        s.guardianEmail,
        fin.remainingBalance,
        fin.status === 'CRITICAL' ? 'CRITIQUE (>7j)' : 'RETARD',
        fin.daysLate
      ];
    });

    const dateStr = new Date().toISOString().slice(0, 10);
    downloadCSV(toCSV(headers, rows), `Liste_Impayes_Relances_${schoolConfig.code}_${dateStr}.csv`);
  }
};
