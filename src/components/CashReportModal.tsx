import React, { useMemo, useState } from 'react';
import { Printer, X, BarChart3, FileSpreadsheet } from 'lucide-react';
import { PaymentMethod, PaymentTransaction, SchoolConfig } from '../types';
import { formatCurrency, formatPaymentMethod } from '../utils/formatters';
import { exportUtils, CashReportRow } from '../utils/exportUtils';

interface CashReportModalProps {
  payments: PaymentTransaction[];
  schoolConfig: SchoolConfig;
  cashierName: string;
  onClose: () => void;
}

type PeriodType = 'MONTH' | 'SCHOOL_YEAR' | 'CIVIL_YEAR';

const MONTH_NAMES = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

// Regroupements identiques à l'arrêté journalier
const CASH_METHODS: PaymentMethod[] = ['ESPECES'];
const MOBILE_METHODS: PaymentMethod[] = ['WAVE', 'ORANGE_MONEY', 'MTN_MOMO', 'MONEROO'];
const BANK_METHODS: PaymentMethod[] = ['CHEQUE', 'VIREMENT_BANCAIRE', 'CARTE'];
const ALL_METHODS: PaymentMethod[] = [...CASH_METHODS, ...MOBILE_METHODS, ...BANK_METHODS];

// La rentrée a lieu en septembre : de septembre à décembre, l'année scolaire commence l'année en cours
function currentSchoolYearStart(now: Date): number {
  return now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
}

function emptyRow(label: string): CashReportRow {
  return { label, count: 0, cash: 0, mobileMoney: 0, bank: 0, total: 0 };
}

function addToRow(row: CashReportRow, p: PaymentTransaction) {
  row.count += 1;
  row.total += p.amount;
  if (CASH_METHODS.includes(p.method)) row.cash += p.amount;
  else if (MOBILE_METHODS.includes(p.method)) row.mobileMoney += p.amount;
  else row.bank += p.amount;
}

export const CashReportModal: React.FC<CashReportModalProps> = ({
  payments,
  schoolConfig,
  cashierName,
  onClose,
}) => {
  const [now] = useState(() => new Date()); // date d'ouverture du rapport, figée pendant l'affichage
  const [periodType, setPeriodType] = useState<PeriodType>('MONTH');
  const [month, setMonth] = useState<string>(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const [schoolYearStart, setSchoolYearStart] = useState<number>(currentSchoolYearStart(now));
  const [civilYear, setCivilYear] = useState<number>(now.getFullYear());

  // Années proposées : celles des paiements enregistrés, plus l'année en cours
  const currentYear = now.getFullYear();
  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear]);
    payments.forEach((p) => {
      const y = new Date(p.timestamp).getFullYear();
      if (Number.isFinite(y)) years.add(y);
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [payments, currentYear]);

  // Bornes de la période : [start, end)
  const { start, end, title } = useMemo(() => {
    if (periodType === 'MONTH') {
      const [y, m] = month.split('-').map(Number);
      return {
        start: new Date(y, m - 1, 1),
        end: new Date(y, m, 1),
        title: `${MONTH_NAMES[m - 1]} ${y}`,
      };
    }
    if (periodType === 'SCHOOL_YEAR') {
      return {
        start: new Date(schoolYearStart, 8, 1),
        end: new Date(schoolYearStart + 1, 8, 1),
        title: `Année scolaire ${schoolYearStart}-${schoolYearStart + 1} (sept. à août)`,
      };
    }
    return {
      start: new Date(civilYear, 0, 1),
      end: new Date(civilYear + 1, 0, 1),
      title: `Année civile ${civilYear}`,
    };
  }, [periodType, month, schoolYearStart, civilYear]);

  // Bornes en millisecondes : des nombres stables comme dépendances de calcul
  const startTime = start.getTime();
  const endTime = end.getTime();

  const periodPayments = useMemo(
    () =>
      payments
        .filter((p) => {
          const t = new Date(p.timestamp).getTime();
          return t >= startTime && t < endTime;
        })
        .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()),
    [payments, startTime, endTime]
  );

  // Ventilation : par jour pour un mois, par mois pour une année
  const breakdownRows = useMemo(() => {
    const start = new Date(startTime);
    const rows: CashReportRow[] = [];
    if (periodType === 'MONTH') {
      const daysInMonth = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
      for (let day = 1; day <= daysInMonth; day++) {
        rows.push(emptyRow(`${String(day).padStart(2, '0')}/${String(start.getMonth() + 1).padStart(2, '0')}/${start.getFullYear()}`));
      }
      periodPayments.forEach((p) => addToRow(rows[new Date(p.timestamp).getDate() - 1], p));
      return rows.filter((r) => r.count > 0); // un mois affiche seulement les jours avec encaissements
    }
    for (let i = 0; i < 12; i++) {
      const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
      rows.push(emptyRow(`${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`));
    }
    periodPayments.forEach((p) => {
      const d = new Date(p.timestamp);
      const index = (d.getFullYear() - start.getFullYear()) * 12 + (d.getMonth() - start.getMonth());
      if (rows[index]) addToRow(rows[index], p);
    });
    return rows;
  }, [periodPayments, periodType, startTime]);

  const totals = useMemo(() => {
    const row = emptyRow('TOTAL');
    periodPayments.forEach((p) => addToRow(row, p));
    return row;
  }, [periodPayments]);

  const byMethod = useMemo(() => {
    const map = new Map<PaymentMethod, { count: number; total: number }>();
    periodPayments.forEach((p) => {
      const entry = map.get(p.method) || { count: 0, total: 0 };
      entry.count += 1;
      entry.total += p.amount;
      map.set(p.method, entry);
    });
    return ALL_METHODS.filter((m) => map.has(m)).map((m) => ({ method: m, ...map.get(m)! }));
  }, [periodPayments]);

  const byClass = useMemo(() => {
    const map = new Map<string, { count: number; total: number; students: Set<string> }>();
    periodPayments.forEach((p) => {
      const entry = map.get(p.className) || { count: 0, total: 0, students: new Set<string>() };
      entry.count += 1;
      entry.total += p.amount;
      entry.students.add(p.studentId);
      map.set(p.className, entry);
    });
    return Array.from(map.entries())
      .map(([className, v]) => ({ className, count: v.count, total: v.total, students: v.students.size }))
      .sort((a, b) => b.total - a.total);
  }, [periodPayments]);

  const money = (n: number) => formatCurrency(n, schoolConfig.currency);
  const cell: React.CSSProperties = { padding: '0.45rem 0.5rem' };
  const num: React.CSSProperties = { ...cell, textAlign: 'right', fontFamily: 'var(--font-mono)' };

  return (
    <div className="modal-overlay print-active-overlay" onClick={onClose}>
      <div
        className="modal-content"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '920px', background: '#ffffff' }}
      >
        {/* Barre d'actions (masquée à l'impression) */}
        <div className="no-print" style={{
          padding: '1rem 1.5rem',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.75rem',
          background: '#f8fafc'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <BarChart3 size={20} color="var(--primary)" />
            <span style={{ fontWeight: 800, fontSize: '1rem' }}>Rapport de Caisse Mensuel & Annuel</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button
              onClick={() => exportUtils.exportCashReportToCSV(title, breakdownRows, totals, schoolConfig)}
              className="btn btn-secondary"
              style={{ padding: '0.45rem 0.85rem', fontSize: '0.8rem', background: '#f0fdf4', borderColor: '#bbf7d0', color: '#15803d' }}
            >
              <FileSpreadsheet size={15} />
              <span>Excel</span>
            </button>
            <button
              onClick={() => window.print()}
              className="btn btn-primary"
              style={{ padding: '0.45rem 0.95rem', fontSize: '0.8rem' }}
            >
              <Printer size={15} />
              <span>Imprimer</span>
            </button>
            <button
              onClick={onClose}
              aria-label="Fermer"
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: '#e2e8f0',
                color: '#64748b'
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Choix de la période (masqué à l'impression) */}
        <div className="no-print" style={{ padding: '1rem 1.5rem', borderBottom: '1px solid var(--border-color)', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {([
            { key: 'MONTH', label: 'Mensuel' },
            { key: 'SCHOOL_YEAR', label: 'Année scolaire' },
            { key: 'CIVIL_YEAR', label: 'Année civile' },
          ] as const).map(({ key, label }) => (
            <button
              key={key}
              type="button"
              onClick={() => setPeriodType(key)}
              style={{
                fontSize: '0.8rem',
                padding: '0.4rem 0.85rem',
                borderRadius: '8px',
                fontWeight: 800,
                border: '1.5px solid',
                borderColor: periodType === key ? 'var(--primary)' : '#cbd5e1',
                background: periodType === key ? 'var(--primary)' : '#ffffff',
                color: periodType === key ? '#ffffff' : 'var(--text-primary)',
                cursor: 'pointer'
              }}
            >
              {label}
            </button>
          ))}

          {periodType === 'MONTH' && (
            <input
              type="month"
              value={month}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className="form-input"
              style={{ width: 'auto', fontSize: '0.85rem', padding: '0.35rem 0.6rem' }}
            />
          )}
          {periodType === 'SCHOOL_YEAR' && (
            <select
              value={schoolYearStart}
              onChange={(e) => setSchoolYearStart(Number(e.target.value))}
              className="form-select"
              style={{ width: 'auto', fontSize: '0.85rem', padding: '0.35rem 0.6rem' }}
            >
              {Array.from(new Set([...availableYears, ...availableYears.map((y) => y - 1)]))
                .sort((a, b) => b - a)
                .map((y) => (
                  <option key={y} value={y}>{y}-{y + 1}</option>
                ))}
            </select>
          )}
          {periodType === 'CIVIL_YEAR' && (
            <select
              value={civilYear}
              onChange={(e) => setCivilYear(Number(e.target.value))}
              className="form-select"
              style={{ width: 'auto', fontSize: '0.85rem', padding: '0.35rem 0.6rem' }}
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          )}
        </div>

        {/* Document imprimable */}
        <div className="printable-receipt" style={{ padding: '2rem', background: '#ffffff' }}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            borderBottom: '2px solid #0f172a',
            paddingBottom: '1rem',
            marginBottom: '1.25rem',
            gap: '1rem'
          }}>
            <div>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 900, textTransform: 'uppercase', color: '#0f172a' }}>
                {schoolConfig.name}
              </h2>
              <div style={{ fontSize: '0.75rem', color: '#475569' }}>
                {schoolConfig.stampText} • Année {schoolConfig.academicYear}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '0.72rem', color: '#64748b' }}>
              Édité le <strong>{now.toLocaleDateString('fr-FR')}</strong>
              <div>par {cashierName}</div>
            </div>
          </div>

          <div style={{ textAlign: 'center', margin: '1rem 0 1.5rem' }}>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 900, textTransform: 'uppercase' }}>Rapport des Encaissements</h3>
            <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontWeight: 700 }}>{title}</p>
          </div>

          {/* Totaux par famille de règlement */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.85rem', marginBottom: '1.25rem' }}>
            {[
              { label: 'Espèces', value: totals.cash, bg: '#f0fdf4', border: '#a7f3d0', color: '#166534' },
              { label: 'Mobile Money & en ligne', value: totals.mobileMoney, bg: '#eff6ff', border: '#bfdbfe', color: '#1e40af' },
              { label: 'Chèques, virements, cartes', value: totals.bank, bg: '#faf5ff', border: '#e9d5ff', color: '#6b21a8' },
            ].map((box) => (
              <div key={box.label} style={{ background: box.bg, border: `1.5px solid ${box.border}`, padding: '0.85rem', borderRadius: '8px', textAlign: 'center' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: box.color, textTransform: 'uppercase' }}>{box.label}</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 900, color: box.color }}>{money(box.value)}</div>
              </div>
            ))}
          </div>

          <div style={{
            background: '#0f172a',
            color: '#fff',
            borderRadius: '8px',
            padding: '1rem 1.5rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.5rem',
            marginBottom: '1.75rem'
          }}>
            <div>
              <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: '#94a3b8', fontWeight: 700 }}>Recette totale de la période</div>
              <div style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>
                {totals.count} encaissement(s){totals.count > 0 && ` • moyenne ${money(totals.total / totals.count)}`}
              </div>
            </div>
            <div style={{ fontSize: '1.7rem', fontWeight: 900, color: '#10b981', fontFamily: 'var(--font-mono)' }}>
              {money(totals.total)}
            </div>
          </div>

          {/* Ventilation chronologique */}
          <div style={{ fontWeight: 800, fontSize: '0.85rem', marginBottom: '0.5rem', textTransform: 'uppercase' }}>
            {periodType === 'MONTH' ? 'Encaissements par jour' : 'Encaissements par mois'}
          </div>
          <div style={{ overflowX: 'auto', marginBottom: '1.75rem' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
              <thead>
                <tr style={{ background: '#f1f5f9', borderBottom: '1px solid #cbd5e1' }}>
                  <th style={{ ...cell, textAlign: 'left' }}>{periodType === 'MONTH' ? 'Jour' : 'Mois'}</th>
                  <th style={{ ...cell, textAlign: 'right' }}>Nb</th>
                  <th style={{ ...cell, textAlign: 'right' }}>Espèces</th>
                  <th style={{ ...cell, textAlign: 'right' }}>Mobile Money</th>
                  <th style={{ ...cell, textAlign: 'right' }}>Banque</th>
                  <th style={{ ...cell, textAlign: 'right' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {breakdownRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                      Aucun encaissement sur cette période.
                    </td>
                  </tr>
                ) : (
                  breakdownRows.map((row) => (
                    <tr key={row.label} style={{ borderBottom: '1px solid #f1f5f9', color: row.count === 0 ? '#94a3b8' : undefined }}>
                      <td style={{ ...cell, fontWeight: 600 }}>{row.label}</td>
                      <td style={num}>{row.count}</td>
                      <td style={num}>{money(row.cash)}</td>
                      <td style={num}>{money(row.mobileMoney)}</td>
                      <td style={num}>{money(row.bank)}</td>
                      <td style={{ ...num, fontWeight: 800 }}>{money(row.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              {totals.count > 0 && (
                <tfoot>
                  <tr style={{ borderTop: '2px solid #0f172a', fontWeight: 900 }}>
                    <td style={cell}>TOTAL</td>
                    <td style={num}>{totals.count}</td>
                    <td style={num}>{money(totals.cash)}</td>
                    <td style={num}>{money(totals.mobileMoney)}</td>
                    <td style={num}>{money(totals.bank)}</td>
                    <td style={num}>{money(totals.total)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {totals.count > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
              {/* Détail par mode de paiement */}
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.85rem', marginBottom: '0.5rem', textTransform: 'uppercase' }}>Par mode de règlement</div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                  <tbody>
                    {byMethod.map((m) => (
                      <tr key={m.method} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={cell}>{formatPaymentMethod(m.method)}</td>
                        <td style={num}>{m.count}</td>
                        <td style={{ ...num, fontWeight: 800 }}>{money(m.total)}</td>
                        <td style={{ ...num, color: '#64748b' }}>{Math.round((m.total / totals.total) * 100)} %</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Détail par classe */}
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.85rem', marginBottom: '0.5rem', textTransform: 'uppercase' }}>Par classe</div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                  <tbody>
                    {byClass.map((c) => (
                      <tr key={c.className} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={cell}>{c.className}</td>
                        <td style={{ ...num, color: '#64748b' }}>{c.students} élève(s)</td>
                        <td style={{ ...num, fontWeight: 800 }}>{money(c.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Visas */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, 1fr)',
            gap: '3rem',
            paddingTop: '1.25rem',
            borderTop: '2px solid #0f172a'
          }}>
            <div>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '2.5rem' }}>L'Économe / Intendant</div>
              <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>{schoolConfig.bursarName}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', marginBottom: '2.5rem' }}>Le Chef d'Établissement (Visa)</div>
              <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>{schoolConfig.directorName}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
