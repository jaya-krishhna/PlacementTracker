// Personal-mail domains. Sync does NOT auto-detect domain rules for these
// (approving "gmail.com" would approve every Gmail user). Address rules are
// still detected, and a domain rule can still be added manually.
// This is not a list of job platforms and plays no part in retrieval.
export const FREE_MAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'outlook.in',
  'hotmail.com',
  'live.com',
  'msn.com',
  'yahoo.com',
  'yahoo.co.in',
  'yahoo.in',
  'ymail.com',
  'rocketmail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'zohomail.com',
  'zohomail.in',
  'rediffmail.com',
  'gmx.com',
  'gmx.net',
  'mail.com',
  'yandex.com',
  'yandex.ru',
  'tutanota.com',
  'fastmail.com',
]);

export function isFreeMailDomain(domain) {
  return FREE_MAIL_DOMAINS.has(String(domain ?? '').toLowerCase());
}