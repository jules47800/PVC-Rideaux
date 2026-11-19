/**
 * Affichage commun des demandes de devis (liste, fiche, saisie) : dates,
 * montants, badges de statut. Les libellés sont en français ; i18n.js les
 * traduit à l'affichage. Les données saisies par les clients sont marquées
 * `data-no-i18n` pour n'être jamais traduites.
 */
import { locale, t } from './i18n.js';
import { escapeHtml } from '../../../lib/blog/model.js';
import { QUOTE_SOURCES, QUOTE_STATUSES, optionLabel } from '../../../lib/quotes/model.js';

const TIME_ZONE = 'Europe/Paris';

const dateFormatter = new Intl.DateTimeFormat(locale, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: TIME_ZONE,
});
const dateTimeFormatter = new Intl.DateTimeFormat(locale, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: TIME_ZONE,
});
const moneyFormatter = new Intl.NumberFormat(locale, {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 2,
});
const roundMoneyFormatter = new Intl.NumberFormat(locale, {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});

/** Instant ISO → « 19 nov. 2026 » */
export const formatDate = (iso) => (iso ? dateFormatter.format(new Date(iso)) : '—');

/** Jour « 2026-11-26 » → « 26 nov. 2026 » (sans décalage de fuseau). */
export const formatDay = (day) => (day ? dateFormatter.format(new Date(`${day}T12:00:00Z`)) : '—');

/** Instant ISO → « 19 novembre 2026 à 10:04 » */
export const formatDateTime = (iso) => dateTimeFormatter.format(new Date(iso));

export const formatMoney = (amount, { round = false } = {}) =>
  amount === null || amount === undefined
    ? '—'
    : (round ? roundMoneyFormatter : moneyFormatter).format(amount);

/** Valeur pour un champ de saisie du montant (« 1250,5 » en français). */
export const amountInputValue = (amount) =>
  amount === null || amount === undefined
    ? ''
    : String(amount).replace('.', locale === 'fr-FR' ? ',' : '.');

export const statusBadge = (status) =>
  `<span class="badge badge--quote-${escapeHtml(status)}">${escapeHtml(QUOTE_STATUSES[status] ?? status)}</span>`;

export const sourceLabel = (source) => QUOTE_SOURCES[source] ?? source;

export const productLabel = (product) =>
  product ? optionLabel('product', product) : 'Non précisé';

export const profileLabel = (profile) => (profile ? optionLabel('profile', profile) : '—');

/** Texte saisi par un client ou l'équipe : échappé et jamais traduit. */
export const userText = (value, tag = 'span') =>
  `<${tag} data-no-i18n>${escapeHtml(value ?? '')}</${tag}>`;

/** « Il y a 3 jours » : délai depuis la réception, pour repérer les demandes en attente. */
export function ageLabel(iso, now = new Date()) {
  const days = Math.floor((now - new Date(iso)) / 86_400_000);
  if (days <= 0) return t('Aujourd’hui');
  if (days === 1) return t('Hier');
  return t(`Il y a ${days} jours`);
}
