/**
 * Fiche d'une demande de devis (/admin/devis/demande/?id=42) : configuration,
 * coordonnées (corrigeables), suivi (statut, montant, relance, personne),
 * notes et historique, suppression définitive.
 */
import { t } from './i18n.js';
import { deleteQuote, fetchQuote, updateQuote } from './api.js';
import {
  amountInputValue,
  formatDateTime,
  formatDay,
  formatMoney,
  productLabel,
  profileLabel,
  sourceLabel,
  statusBadge,
  userText,
} from './quotes-ui.js';
import { refreshNewQuotesBadge, requireSession, setFlash, showFlash } from './session.js';
import { escapeHtml } from '../../../lib/blog/model.js';
import {
  CONTACT_FIELDS,
  QUOTE_STATUSES,
  addDays,
  configEntries,
  todayInParis,
} from '../../../lib/quotes/model.js';

const $ = (selector) => document.querySelector(selector);
const id = new URLSearchParams(window.location.search).get('id') ?? '';

const CONTACT_LABELS = {
  name: 'Nom',
  company: 'Société',
  email: 'E-mail',
  phone: 'Téléphone',
  postalCode: 'Code postal',
};

let quote;
let currentUser;
/** Comptes de l'espace d'édition (choix « Suivie par »). */
let users = [];

/* --------------------------------------------------------------------------
   Rendu
   -------------------------------------------------------------------------- */

/** Ligne d'une liste de définitions ; `html` : valeur déjà échappée. */
const detailRow = (label, html) => `<div><dt>${escapeHtml(label)}</dt><dd>${html}</dd></div>`;

function renderHead() {
  document.title = `${quote.reference} · ${t('Demande de devis')}`;
  $('[data-ref]').textContent = quote.reference;
  $('[data-status-badge]').innerHTML = statusBadge(quote.status);
  $('[data-name]').textContent = quote.company ? `${quote.name} · ${quote.company}` : quote.name;
  $('[data-received]').textContent = t(
    `Reçue le ${formatDateTime(quote.createdAt)} · ${t(sourceLabel(quote.source))}`,
  );
  $('[data-take]').hidden = quote.status !== 'new';

  const mail = $('[data-mail]');
  mail.hidden = !quote.email;
  if (quote.email) {
    // Message au client : toujours en français.
    const subject = `Votre demande de devis ${quote.reference} – IsoRideaux`;
    const body = `Bonjour,\n\nMerci pour votre demande de devis (${productLabel(quote.product).toLowerCase()}).\n\n`;
    mail.href = `mailto:${encodeURIComponent(quote.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }
  const call = $('[data-call]');
  call.hidden = !quote.phone;
  if (quote.phone) call.href = `tel:${quote.phone.replace(/[^\d+]/g, '')}`;
}

function renderRequest() {
  $('[data-request]').innerHTML = [
    detailRow(t('Produit'), escapeHtml(t(productLabel(quote.product)))),
    detailRow(t('Profil'), escapeHtml(t(profileLabel(quote.profile)))),
    ...configEntries(quote).map(([label, value]) =>
      detailRow(t(label), escapeHtml(t(String(value)))),
    ),
  ].join('');
  $('[data-message-block]').hidden = !quote.message;
  $('[data-message]').textContent = quote.message ?? '';
}

function renderContact() {
  const link = (href, text) => `<a href="${escapeHtml(href)}" data-no-i18n>${escapeHtml(text)}</a>`;
  const values = {
    name: userText(quote.name),
    company: quote.company ? userText(quote.company) : '—',
    email: quote.email ? link(`mailto:${quote.email}`, quote.email) : '—',
    phone: quote.phone ? link(`tel:${quote.phone.replace(/[^\d+]/g, '')}`, quote.phone) : '—',
    postalCode: quote.postalCode ? userText(quote.postalCode) : '—',
  };
  $('[data-contact]').innerHTML = Object.keys(CONTACT_FIELDS)
    .map((field) => detailRow(t(CONTACT_LABELS[field]), values[field]))
    .join('');

  const form = $('[data-contact-form]');
  Object.keys(CONTACT_FIELDS).forEach((field) => {
    form.elements[field].value = quote[field] ?? '';
  });
}

function renderFollowForm() {
  $('[data-status-options]').innerHTML = Object.entries(QUOTE_STATUSES)
    .map(
      ([value, label]) => `<label class="status-option status-option--${value}">
        <input type="radio" name="status" value="${value}" ${value === quote.status ? 'checked' : ''} />
        <span>${escapeHtml(label)}</span>
      </label>`,
    )
    .join('');

  const form = $('[data-follow-form]');
  form.elements.amount.value = amountInputValue(quote.amount);
  form.elements.followUpOn.value = quote.followUpOn ?? '';

  const select = $('[data-assignee-options]');
  const options = [...new Set([...users, quote.assignee].filter(Boolean))];
  select.innerHTML = `<option value="">${escapeHtml(t('Personne'))}</option>${options
    .map((user) => `<option value="${escapeHtml(user)}">${escapeHtml(user)}</option>`)
    .join('')}`;
  select.value = quote.assignee ?? '';
  setFollowStatus('');
}

/** Contenu d'un événement de l'historique (HTML). */
function describeEvent(event) {
  const { data } = event;
  const change = (from, to) =>
    `<span>${escapeHtml(from)}</span> <span aria-hidden="true">→</span><span class="visually-hidden">${escapeHtml(t('devient'))}</span> <span>${escapeHtml(to)}</span>`;
  switch (event.kind) {
    case 'created':
      return data.source === 'site'
        ? `<span>${escapeHtml(t('Demande reçue par le site'))}</span>`
        : `<span>${escapeHtml(t('Demande saisie à la main'))}</span> <span>(${escapeHtml(t(sourceLabel(data.source)))})</span>`;
    case 'status':
      return `<strong>${escapeHtml(t('Statut'))}</strong> ${change(t(QUOTE_STATUSES[data.from] ?? data.from), t(QUOTE_STATUSES[data.to] ?? data.to))}`;
    case 'amount':
      return `<strong>${escapeHtml(t('Montant HT'))}</strong> ${change(formatMoney(data.from), formatMoney(data.to))}`;
    case 'followUp':
      return data.to
        ? `<strong>${escapeHtml(t('Relance prévue le'))}</strong> <span>${escapeHtml(formatDay(data.to))}</span>`
        : `<span>${escapeHtml(t('Relance annulée'))}</span>`;
    case 'assignee':
      return data.to
        ? `<strong>${escapeHtml(t('Suivie par'))}</strong> ${userText(data.to)}`
        : `<span>${escapeHtml(t('Plus personne ne suit la demande'))}</span>`;
    case 'contact':
      return `<strong>${escapeHtml(t('Coordonnées corrigées'))}</strong> <span>${escapeHtml(
        data.fields.map((field) => t(CONTACT_LABELS[field] ?? field)).join(', '),
      )}</span>`;
    case 'note':
      return `<p class="timeline__note" data-no-i18n>${escapeHtml(data.text)}</p>`;
    case 'notification':
      return `<span class="timeline__warning">${escapeHtml(t('L’e-mail de notification n’a pas pu être envoyé : la demande n’est visible qu’ici.'))}</span>`;
    default:
      return `<span>${escapeHtml(event.kind)}</span>`;
  }
}

function renderTimeline(events) {
  $('[data-timeline]').innerHTML = [...events]
    .reverse()
    .map(
      (event) => `<li class="timeline__item timeline__item--${escapeHtml(event.kind)}">
        <div class="timeline__body">${describeEvent(event)}</div>
        <p class="timeline__meta">
          <span>${escapeHtml(formatDateTime(event.createdAt))}</span>
          ${event.author ? `· ${userText(event.author)}` : ''}
        </p>
      </li>`,
    )
    .join('');
}

function render({ quote: next, events, users: accounts }) {
  quote = next;
  if (accounts) users = accounts;
  renderHead();
  renderRequest();
  renderContact();
  renderFollowForm();
  renderTimeline(events);
  $('[data-quote]').hidden = false;
}

/* --------------------------------------------------------------------------
   Enregistrements
   -------------------------------------------------------------------------- */

function setFollowStatus(message, type = '') {
  const status = $('[data-follow-status]');
  status.textContent = message ? t(message) : '';
  status.className = `follow-form__status${type ? ` save-status--${type}` : ''}`;
}

function showFieldErrors(errors = {}) {
  document.querySelectorAll('[data-error-for]').forEach((element) => {
    const message = errors[element.dataset.errorFor];
    element.hidden = !message;
    element.textContent = message ? t(message) : '';
    const field = $(`[data-follow-form] [name="${element.dataset.errorFor}"]`);
    field?.setAttribute('aria-invalid', String(Boolean(message)));
  });
}

/** Envoie une modification et réaffiche la fiche ; renvoie false en cas d'erreur. */
async function save(changes, { onError } = {}) {
  try {
    render(await updateQuote(id, changes));
    refreshNewQuotesBadge();
    return true;
  } catch (error) {
    onError?.(error);
    return false;
  }
}

function initFollowForm() {
  const form = $('[data-follow-form]');
  form.addEventListener('input', () => setFollowStatus('Modifications non enregistrées'));

  form.addEventListener('click', (event) => {
    const button = event.target.closest('[data-in-days]');
    if (!button) return;
    const days = button.dataset.inDays;
    form.elements.followUpOn.value = days ? addDays(todayInParis(), Number(days)) : '';
    setFollowStatus('Modifications non enregistrées');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('[data-follow-save]');
    button.disabled = true;
    setFollowStatus('Enregistrement…');
    showFieldErrors();
    const saved = await save(
      {
        status: form.elements.status.value,
        amount: form.elements.amount.value,
        followUpOn: form.elements.followUpOn.value || null,
        assignee: form.elements.assignee.value || null,
      },
      {
        onError: (error) => {
          showFieldErrors(error.data?.errors);
          setFollowStatus(error.message, 'error');
        },
      },
    );
    if (saved) setFollowStatus('Suivi enregistré.', 'success');
    button.disabled = false;
  });

  const takeButton = $('[data-take]');
  takeButton.addEventListener('click', async () => {
    takeButton.disabled = true;
    await save(
      { status: 'in_progress', ...(quote.assignee ? {} : { assignee: currentUser }) },
      { onError: (error) => setFollowStatus(error.message, 'error') },
    );
    takeButton.disabled = false;
  });
}

function initNoteForm() {
  const form = $('[data-note-form]');
  const errorBox = $('[data-note-error]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = form.elements.note.value.trim();
    if (!text) return form.elements.note.focus();
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    errorBox.hidden = true;
    const saved = await save(
      { note: text },
      {
        onError: (error) => {
          errorBox.textContent = t(error.message);
          errorBox.hidden = false;
        },
      },
    );
    if (saved) form.reset();
    button.disabled = false;
  });
}

function initContactForm() {
  const form = $('[data-contact-form]');
  const errorBox = $('[data-contact-error]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const contact = Object.fromEntries(
      Object.keys(CONTACT_FIELDS).map((field) => [field, form.elements[field].value]),
    );
    errorBox.hidden = true;
    const saved = await save(
      { contact },
      {
        onError: (error) => {
          const details = Object.values(error.data?.errors ?? {}).map((message) => t(message));
          errorBox.textContent = [t(error.message), ...details].join(' ');
          errorBox.hidden = false;
        },
      },
    );
    if (saved) $('[data-contact-edit]').open = false;
  });
}

function initDelete() {
  const button = $('[data-delete]');
  button.addEventListener('click', async () => {
    const confirmed = window.confirm(
      t(`Supprimer définitivement la demande ${quote.reference} et son historique ?`),
    );
    if (!confirmed) return;
    button.disabled = true;
    try {
      await deleteQuote(id);
      setFlash('success', t(`Demande ${quote.reference} supprimée définitivement.`));
      window.location.assign('/admin/devis/');
    } catch (error) {
      window.alert(t(error.message));
      button.disabled = false;
    }
  });
}

/* --------------------------------------------------------------------------
   Démarrage
   -------------------------------------------------------------------------- */

// Retour vers la liste avec ses filtres.
const referrer = document.referrer ? new URL(document.referrer) : null;
if (referrer?.origin === window.location.origin && referrer.pathname === '/admin/devis/') {
  $('[data-back]').href = referrer.pathname + referrer.search;
}

({ user: currentUser } = await requireSession());
showFlash($('[data-flash]'));
initFollowForm();
initNoteForm();
initContactForm();
initDelete();
try {
  render(await fetchQuote(id));
} catch (error) {
  const box = $('[data-quote-error]');
  box.textContent = t(error.message);
  box.hidden = false;
} finally {
  $('[data-quote-loading]').hidden = true;
}
