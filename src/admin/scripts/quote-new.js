/**
 * Saisie d'une demande de devis reçue hors du site (/admin/devis/nouvelle/).
 * La vérification complète est faite par le serveur (lib/quotes/model.js).
 */
import { t } from './i18n.js';
import { createQuote } from './api.js';
import { requireSession, setFlash } from './session.js';
import { escapeHtml } from '../../../lib/blog/model.js';
import { OPTION_LABELS } from '../../../lib/forms.js';
import { QUOTE_SOURCES } from '../../../lib/quotes/model.js';

const $ = (selector) => document.querySelector(selector);
const form = $('[data-new-quote-form]');
const FIELDS = [
  'source',
  'profile',
  'product',
  'name',
  'company',
  'email',
  'phone',
  'postalCode',
  'message',
];

const options = (entries) =>
  entries
    .map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`)
    .join('');

function showErrors(errors = {}) {
  document.querySelectorAll('[data-error-for]').forEach((element) => {
    const message = errors[element.dataset.errorFor];
    element.hidden = !message;
    element.textContent = message ? t(message) : '';
    form.elements[element.dataset.errorFor]?.setAttribute('aria-invalid', String(Boolean(message)));
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('[data-submit]');
  const errorBox = $('[data-form-error]');
  button.disabled = true;
  errorBox.hidden = true;
  showErrors();

  try {
    const quote = Object.fromEntries(FIELDS.map((name) => [name, form.elements[name].value]));
    const { quote: created } = await createQuote(quote);
    setFlash('success', t(`Demande ${created.reference} enregistrée.`));
    window.location.assign(`/admin/devis/demande/?id=${created.id}`);
  } catch (error) {
    showErrors(error.data?.errors);
    errorBox.textContent = t(error.message);
    errorBox.hidden = false;
    form.querySelector('[aria-invalid="true"]')?.focus();
    button.disabled = false;
  }
});

await requireSession();
$('[data-source-options]').innerHTML = options(
  Object.entries(QUOTE_SOURCES).filter(([value]) => value !== 'site'),
);
$('[data-product-options]').insertAdjacentHTML(
  'beforeend',
  options(Object.entries(OPTION_LABELS.product)),
);
form.elements.name.focus();
