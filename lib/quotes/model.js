/**
 * Demandes de devis : modèle partagé par les fonctions serveur (enregistrement,
 * espace d'édition) et l'interface de suivi (navigateur). Aucune dépendance à
 * Node ni au navigateur.
 *
 * Une demande (format JSON échangé avec l'espace d'édition) :
 *   id, reference (« DV-00042 »), createdAt, updatedAt, statusChangedAt (ISO 8601),
 *   source (site | phone | email | visit | other), status (voir QUOTE_STATUSES),
 *   profile, product, name, company, email, phone, postalCode, message,
 *   config { width, height, pvc_type… }   configuration choisie dans le formulaire du site,
 *   amount (montant HT du devis, en euros, ou null), followUpOn (« 2026-11-26 » ou null),
 *   assignee (identifiant de la personne qui suit la demande, ou null)
 *
 * Chaque changement est consigné dans l'historique de la demande (événements) :
 *   { id, createdAt, author, kind, data }
 *   kind : created | status | amount | followUp | assignee | contact | note | notification
 */
import { EMAIL_RE, FIELD_LABELS, FORM_FIELDS, OPTION_LABELS } from '../forms.js';
import { normalizeText } from '../blog/model.js';

export const QUOTE_STATUSES = {
  new: 'Nouvelle',
  in_progress: 'En préparation',
  sent: 'Devis envoyé',
  won: 'Gagnée',
  lost: 'Perdue',
};

/** Demandes qui attendent encore une action de l'équipe ou une réponse du client. */
export const OPEN_STATUSES = ['new', 'in_progress', 'sent'];

export const QUOTE_SOURCES = {
  site: 'Site internet',
  phone: 'Téléphone',
  email: 'E-mail',
  visit: 'Salon / visite',
  other: 'Autre',
};

/** Relance proposée automatiquement quand un devis est envoyé. */
export const FOLLOW_UP_DAYS_AFTER_SENT = 7;

export const MAX_NOTE_LENGTH = 3000;
const MAX_TEXT_LENGTH = 200;
const MAX_AMOUNT = 10_000_000;
const TIME_ZONE = 'Europe/Paris';

/** Coordonnées modifiables : nom du champ JSON → nom du champ du formulaire du site. */
export const CONTACT_FIELDS = {
  name: 'name',
  company: 'company',
  email: 'email',
  phone: 'phone',
  postalCode: 'postal_code',
};

/** Champs du formulaire du site qui ne relèvent pas de la configuration du produit. */
const NON_CONFIG_FIELDS = new Set([
  'profile',
  'product',
  'message',
  'consent',
  ...Object.values(CONTACT_FIELDS),
]);

/* --------------------------------------------------------------------------
   Références et dates
   -------------------------------------------------------------------------- */

/** 42 → « DV-00042 » */
export const quoteReference = (id) => `DV-${String(id).padStart(5, '0')}`;

const isoDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Date du jour à Paris : « 2026-11-19 ». */
export const todayInParis = (now = new Date()) => isoDayFormatter.format(now);

/** Instant ISO 8601 → jour à Paris (« 2026-11-19 »), ou chaîne vide. */
export function dayInParis(iso) {
  const date = new Date(iso ?? '');
  return Number.isNaN(date.getTime()) ? '' : todayInParis(date);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** « 2026-11-19 » valide (le 31 février est refusé). */
export function isValidDay(value) {
  if (typeof value !== 'string' || !DAY_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** « 2026-11-19 » + 7 → « 2026-11-26 » */
export function addDays(day, count) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/* --------------------------------------------------------------------------
   Lecture
   -------------------------------------------------------------------------- */

export const isOpen = (quote) => OPEN_STATUSES.includes(quote.status);

/** Demande en cours dont la date de relance est aujourd'hui ou passée. */
export const isDue = (quote, today) =>
  isOpen(quote) && Boolean(quote.followUpOn) && quote.followUpOn <= today;

/** Libellé lisible d'une valeur du formulaire (« 300x3 » → « 300 × 3 mm »). */
export const optionLabel = (field, value) => OPTION_LABELS[field]?.[value] ?? value;

/** Configuration du produit, dans l'ordre du formulaire : [[libellé, valeur lisible]]. */
export function configEntries(quote) {
  const config = quote.config ?? {};
  const known = FORM_FIELDS.devis.filter((name) => config[name] !== undefined);
  const others = Object.keys(config).filter((name) => !FORM_FIELDS.devis.includes(name));
  return [...known, ...others].map((name) => [
    FIELD_LABELS[name] ?? name,
    optionLabel(name, config[name]),
  ]);
}

/** Texte de recherche (sans accents ni majuscules). */
export const searchableText = (quote) =>
  normalizeText(
    [
      quote.reference,
      quote.name,
      quote.company,
      quote.email,
      quote.phone,
      quote.postalCode,
      quote.message,
      optionLabel('product', quote.product),
    ].join(' '),
  );

/** Indicateurs du tableau de bord. */
export function computeStats(quotes, today) {
  const year = today.slice(0, 4);
  const sum = (list) => list.reduce((total, quote) => total + (quote.amount ?? 0), 0);
  const sent = quotes.filter((quote) => quote.status === 'sent');
  const decided = quotes.filter(
    (quote) => quote.status === 'won' || quote.status === 'lost',
  ).length;
  const won = quotes.filter((quote) => quote.status === 'won');
  const wonThisYear = won.filter((quote) => dayInParis(quote.statusChangedAt).startsWith(year));

  return {
    new: quotes.filter((quote) => quote.status === 'new').length,
    due: quotes.filter((quote) => isDue(quote, today)).length,
    open: quotes.filter(isOpen).length,
    sent: sent.length,
    sentAmount: sum(sent),
    conversionRate: decided ? Math.round((won.length / decided) * 100) : null,
    wonThisYearAmount: sum(wonThisYear),
    wonThisYear: wonThisYear.length,
  };
}

/* --------------------------------------------------------------------------
   Création
   -------------------------------------------------------------------------- */

/** Champs validés par lib/forms.js (formulaire du site) → nouvelle demande. */
export function quoteFromSiteForm(data) {
  const config = Object.fromEntries(
    Object.entries(data).filter(([name]) => !NON_CONFIG_FIELDS.has(name)),
  );
  return {
    source: 'site',
    profile: data.profile ?? null,
    product: data.product ?? null,
    name: data.name,
    company: data.company ?? null,
    email: data.email ?? null,
    phone: data.phone ?? null,
    postalCode: data.postal_code ?? null,
    message: data.message ?? null,
    config,
  };
}

const cleanLine = (value) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT_LENGTH);

const cleanMultiline = (value) =>
  String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, '')
    .trim()
    .slice(0, MAX_NOTE_LENGTH);

/** Coordonnées nettoyées et vérifiées : { values, errors } (chaîne vide → null). */
function checkContact(input, { partial }) {
  const values = {};
  const errors = {};
  for (const field of Object.keys(CONTACT_FIELDS)) {
    if (partial && !Object.hasOwn(input, field)) continue;
    values[field] = cleanLine(input[field]) || null;
  }

  if ((!partial || 'name' in values) && (values.name ?? '').length < 2) {
    errors.name = 'Merci d’indiquer le nom du client.';
  }
  if (values.email && !EMAIL_RE.test(values.email)) errors.email = 'Adresse e-mail invalide.';
  if (values.postalCode && !/^\d{5}$/.test(values.postalCode)) {
    errors.postalCode = 'Indiquez un code postal à 5 chiffres.';
  }
  if (values.phone && !/^[+\d][\d\s.()-]{5,24}$/.test(values.phone)) {
    errors.phone = 'Numéro de téléphone invalide.';
  }
  return { values, errors };
}

/**
 * Demande saisie à la main (appel, e-mail, salon) : { quote, errors }.
 * Le nom et un moyen de contact (e-mail ou téléphone) sont obligatoires.
 */
export function quoteFromManualInput(input = {}) {
  const { values, errors } = checkContact(input, { partial: false });
  if (!values.email && !values.phone && !errors.email && !errors.phone) {
    errors.email = 'Indiquez au moins une adresse e-mail ou un numéro de téléphone.';
  }

  const source = String(input.source ?? '');
  if (!Object.hasOwn(QUOTE_SOURCES, source) || source === 'site') {
    errors.source = 'Choix invalide.';
  }
  const profile = String(input.profile ?? '') || null;
  if (profile && !Object.hasOwn(OPTION_LABELS.profile, profile)) errors.profile = 'Choix invalide.';
  const product = String(input.product ?? '') || null;
  if (product && !Object.hasOwn(OPTION_LABELS.product, product)) errors.product = 'Choix invalide.';

  return {
    quote: {
      source,
      profile,
      product,
      ...values,
      message: cleanMultiline(input.message) || null,
      config: {},
    },
    errors,
  };
}

/** Nouvelle demande complète (avant attribution de l'identifiant). */
export function newQuoteRecord(input, now = new Date()) {
  const timestamp = now.toISOString();
  return {
    ...input,
    status: 'new',
    createdAt: timestamp,
    updatedAt: timestamp,
    statusChangedAt: timestamp,
    amount: null,
    followUpOn: null,
    assignee: null,
  };
}

/* --------------------------------------------------------------------------
   Modification (suivi)
   -------------------------------------------------------------------------- */

/** « 1 234,50 », « 1234.5 », 1234.5 → 1234.5 ; vide → null ; illisible → NaN. */
export function parseAmount(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  const text = String(value)
    .replace(/[\s  €]/g, '')
    .replace(',', '.');
  if (text === '') return null;
  return /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : Number.NaN;
}

/**
 * Vérifie une modification envoyée par l'espace d'édition : { changes, errors }.
 * Champs acceptés : status, amount, followUpOn, assignee, contact { … }, note.
 * @param {string[]} users identifiants des comptes (ADMIN_USERS)
 */
export function normalizePatch(patch = {}, users = []) {
  const changes = {};
  const errors = {};

  if (Object.hasOwn(patch, 'status')) {
    if (Object.hasOwn(QUOTE_STATUSES, patch.status)) changes.status = patch.status;
    else errors.status = 'Statut inconnu.';
  }

  if (Object.hasOwn(patch, 'amount')) {
    const amount = parseAmount(patch.amount);
    if (amount === null) changes.amount = null;
    else if (Number.isNaN(amount) || amount < 0 || amount > MAX_AMOUNT) {
      errors.amount = 'Montant invalide (ex. 1 250,00).';
    } else changes.amount = Math.round(amount * 100) / 100;
  }

  if (Object.hasOwn(patch, 'followUpOn')) {
    if (!patch.followUpOn) changes.followUpOn = null;
    else if (isValidDay(patch.followUpOn)) changes.followUpOn = patch.followUpOn;
    else errors.followUpOn = 'Date invalide.';
  }

  if (Object.hasOwn(patch, 'assignee')) {
    if (!patch.assignee) changes.assignee = null;
    else if (users.includes(patch.assignee)) changes.assignee = patch.assignee;
    else errors.assignee = 'Personne inconnue.';
  }

  if (patch.contact && typeof patch.contact === 'object') {
    const { values, errors: contactErrors } = checkContact(patch.contact, { partial: true });
    Object.assign(errors, contactErrors);
    if (Object.keys(values).length) changes.contact = values;
  }

  if (Object.hasOwn(patch, 'note')) {
    const note = cleanMultiline(patch.note);
    if (note) changes.note = note;
    else errors.note = 'La note est vide.';
  }

  if (!Object.keys(changes).length && !Object.keys(errors).length) {
    errors.form = 'Aucune modification.';
  }
  return { changes, errors };
}

/**
 * Applique une modification vérifiée : { quote, events } (nouvel état et
 * événements d'historique, sans identifiant). Seules les vraies différences
 * sont consignées. Passer au statut « Devis envoyé » programme une relance
 * à J+7 si aucune n'est prévue.
 */
export function applyChanges(quote, changes, { author, now = new Date() }) {
  const timestamp = now.toISOString();
  const next = { ...quote };
  const events = [];
  const record = (kind, data) => events.push({ createdAt: timestamp, author, kind, data });

  const setField = (field, kind, value) => {
    if (value === undefined || next[field] === value) return;
    record(kind, { from: next[field], to: value });
    next[field] = value;
  };

  if (changes.contact) {
    const changed = Object.entries(changes.contact).filter(
      ([field, value]) => next[field] !== value,
    );
    if (changed.length) {
      record('contact', {
        fields: changed.map(([field]) => field),
        from: Object.fromEntries(changed.map(([field]) => [field, next[field]])),
      });
      changed.forEach(([field, value]) => {
        next[field] = value;
      });
    }
  }

  if (changes.status !== undefined && changes.status !== next.status) {
    setField('status', 'status', changes.status);
    next.statusChangedAt = timestamp;
  }
  setField('amount', 'amount', changes.amount);

  let followUpOn = changes.followUpOn;
  const becameSent = changes.status === 'sent' && quote.status !== 'sent';
  if (becameSent && followUpOn === undefined && !next.followUpOn) {
    followUpOn = addDays(todayInParis(now), FOLLOW_UP_DAYS_AFTER_SENT);
  }
  setField('followUpOn', 'followUp', followUpOn);
  setField('assignee', 'assignee', changes.assignee);

  if (changes.note) record('note', { text: changes.note });

  if (events.length) next.updatedAt = timestamp;
  return { quote: next, events };
}

/* --------------------------------------------------------------------------
   Export CSV (Excel, LibreOffice)
   -------------------------------------------------------------------------- */

const CSV_COLUMNS = [
  ['Référence', (quote) => quote.reference],
  ['Reçue le', (quote) => dayInParis(quote.createdAt)],
  ['Statut', (quote) => QUOTE_STATUSES[quote.status]],
  ['Origine', (quote) => QUOTE_SOURCES[quote.source] ?? quote.source],
  ['Profil', (quote) => optionLabel('profile', quote.profile)],
  ['Produit', (quote) => optionLabel('product', quote.product)],
  ['Nom', (quote) => quote.name],
  ['Société', (quote) => quote.company],
  ['E-mail', (quote) => quote.email],
  ['Téléphone', (quote) => quote.phone],
  ['Code postal', (quote) => quote.postalCode],
  ['Montant HT (€)', (quote) => (quote.amount ?? '').toString().replace('.', ',')],
  ['Relance', (quote) => quote.followUpOn],
  ['Suivi par', (quote) => quote.assignee],
  [
    'Configuration',
    (quote) =>
      configEntries(quote)
        .map(([label, value]) => `${label} : ${value}`)
        .join(' ; '),
  ],
  ['Message', (quote) => quote.message],
];

/** Cellule CSV : guillemets doublés ; formule neutralisée (injection dans le tableur). */
function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Export CSV (séparateur « ; », encodage UTF-8 avec BOM pour Excel). */
export function quotesToCsv(quotes) {
  const rows = [
    CSV_COLUMNS.map(([title]) => title),
    ...quotes.map((quote) => CSV_COLUMNS.map(([, read]) => read(quote))),
  ];
  return `﻿${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}\r\n`;
}
