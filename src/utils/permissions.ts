import { UserRole } from '../types';

/**
 * Droits par rôle dans l'interface.
 * La base applique les mêmes règles (supabase_roles.sql) : masquer un bouton ne suffit pas,
 * c'est la base qui refuse réellement l'action.
 */
export type Permission =
  | 'MANAGE_TEAM'        // inviter, changer les rôles, retirer un membre
  | 'EDIT_SCHOOL'        // paramètres de l'école, logo, cachet
  | 'EDIT_FEES'          // grilles tarifaires et échéanciers
  | 'DELETE_STUDENT'     // suppression d'un dossier élève
  | 'CANCEL_RECEIPT';    // avis d'annulation d'un reçu

const RIGHTS: Record<UserRole, Permission[]> = {
  ADMIN: ['MANAGE_TEAM', 'EDIT_SCHOOL', 'EDIT_FEES', 'DELETE_STUDENT', 'CANCEL_RECEIPT'],
  DIRECTOR: ['MANAGE_TEAM', 'EDIT_SCHOOL', 'EDIT_FEES', 'DELETE_STUDENT', 'CANCEL_RECEIPT'],
  BURSAR: ['EDIT_FEES', 'DELETE_STUDENT', 'CANCEL_RECEIPT'],
  CASHIER: [],
};

export function can(role: UserRole, permission: Permission): boolean {
  return RIGHTS[role]?.includes(permission) ?? false;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Administrateur',
  DIRECTOR: 'Directeur',
  BURSAR: 'Économe',
  CASHIER: 'Caissier',
};

// Onglets réservés : un onglet absent de cette liste est ouvert à tous
const TAB_PERMISSIONS: Record<string, Permission> = {
  settings: 'EDIT_SCHOOL',
  fees: 'EDIT_FEES',
  team: 'MANAGE_TEAM',
};

export function canOpenTab(role: UserRole, tab: string): boolean {
  const needed = TAB_PERMISSIONS[tab];
  return !needed || can(role, needed);
}
