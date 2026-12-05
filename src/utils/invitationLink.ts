// Lien d'invitation envoyé par e-mail : https://…/#invitation=adresse@exemple.com
// L'adresse est dans le fragment (#) : il n'est jamais envoyé au serveur ni écrit dans ses journaux.
const PARAM = 'invitation';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function readInvitationFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash) return null;
  const email = new URLSearchParams(hash).get(PARAM)?.trim().toLowerCase() || '';
  return EMAIL_RE.test(email) && email.length <= 254 ? email : null;
}

// Retire le fragment de l'adresse affichée, sans recharger la page
export function clearInvitationFromUrl(): void {
  if (typeof window === 'undefined' || !window.location.hash) return;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

export function buildInvitationUrl(origin: string, email: string): string {
  return `${origin.replace(/\/$/, '')}/#${PARAM}=${encodeURIComponent(email.trim().toLowerCase())}`;
}
