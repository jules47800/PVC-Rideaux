/**
 * Liste des demandes de devis (/admin/devis/) : indicateurs, filtres par
 * statut / profil / produit, recherche, export CSV.
 *
 * Les filtres sont mémorisés dans l'adresse (?statut=sent&q=dupont) : le retour
 * depuis une fiche retrouve la même liste. Toutes les demandes sont chargées en
 * une fois (quelques centaines par an) et filtrées dans le navigateur.
 */
import { t } from './i18n.js';
import { fetchQuotes } from './api.js';
import {
  ageLabel,
  formatDate,
  formatDay,
  formatMoney,
  productLabel,
  profileLabel,
  statusBadge,
  userText,
} from './quotes-ui.js';
import { requireSession, showFlash } from './session.js';
import { escapeHtml, normalizeText } from '../../../lib/blog/model.js';
import { OPTION_LABELS } from '../../../lib/forms.js';
import {
  computeStats,
  isDue,
  isOpen,
  quotesToCsv,
  searchableText,
  todayInParis,
} from '../../../lib/quotes/model.js';

const PAGE_SIZE = 50;
const DEFAULT_STATUS = 'open';

const $ = (selector) => document.querySelector(selector);
const detailUrl = (id) => `/admin/devis/demande/?id=${id}`;

let quotes = [];
let visibleCount = PAGE_SIZE;
const today = todayInParis();

/* --------------------------------------------------------------------------
   Filtres (adresse de la page ↔ champs)
   -------------------------------------------------------------------------- */

const params = new URLSearchParams(window.location.search);
const filters = {
  statut: params.get('statut') || DEFAULT_STATUS,
  profil: params.get('profil') ?? '',
  produit: params.get('produit') ?? '',
  q: params.get('q') ?? '',
};

const STATUS_FILTERS = {
  open: isOpen,
  due: (quote) => isDue(quote, today),
  all: () => true,
};
const matchesStatus = (quote, status) =>
  (STATUS_FILTERS[status] ?? ((item) => item.status === status))(quote);

function saveFiltersInUrl() {
  const next = new URLSearchParams();
  Object.entries(filters).forEach(([name, value]) => {
    if (value && !(name === 'statut' && value === DEFAULT_STATUS)) next.set(name, value);
  });
  const query = next.toString();
  window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname);
}

function filteredQuotes() {
  const words = normalizeText(filters.q).split(' ').filter(Boolean);
  const list = quotes.filter(
    (quote) =>
      matchesStatus(quote, filters.statut) &&
      (!filters.profil || quote.profile === filters.profil) &&
      (!filters.produit || quote.product === filters.produit) &&
      words.every((word) => quote.search.includes(word)),
  );
  // Demandes actives : celles à relancer d'abord (la plus en retard en tête).
  if (filters.statut === 'open' || filters.statut === 'due') {
    list.sort((a, b) => {
      const dueA = isDue(a, today);
      const dueB = isDue(b, today);
      if (dueA !== dueB) return dueA ? -1 : 1;
      if (dueA) return a.followUpOn.localeCompare(b.followUpOn);
      return 0;
    });
  }
  return list;
}

/* --------------------------------------------------------------------------
   Rendu
   -------------------------------------------------------------------------- */

function quoteRow(quote) {
  const due = isDue(quote, today);
  const meta = [quote.company, quote.postalCode].filter(Boolean);
  return `<tr class="${due ? 'is-due' : ''}">
    <td class="quotes-table__client">
      <a class="quotes-table__title" href="${detailUrl(quote.id)}">${userText(quote.name)}</a>
      <span class="quotes-table__meta">${meta.length ? `${userText(meta.join(' · '))} · ` : ''}${escapeHtml(quote.reference)}</span>
    </td>
    <td class="quotes-table__product">
      ${escapeHtml(productLabel(quote.product))}
      <span class="quotes-table__meta">${escapeHtml(profileLabel(quote.profile))}</span>
    </td>
    <td class="quotes-table__date">
      ${escapeHtml(formatDate(quote.createdAt))}
      <span class="quotes-table__meta">${escapeHtml(ageLabel(quote.createdAt))}</span>
    </td>
    <td class="quotes-table__status">${statusBadge(quote.status)}</td>
    <td class="quotes-table__amount${quote.amount === null ? ' is-empty' : ''}">${escapeHtml(formatMoney(quote.amount))}</td>
    <td class="quotes-table__follow-up${due ? ' is-due' : ''}${quote.followUpOn && isOpen(quote) ? '' : ' is-empty'}">
      ${quote.followUpOn && isOpen(quote) ? `${due ? `<span class="visually-hidden">${escapeHtml(t('À relancer :'))}</span>` : ''}${escapeHtml(formatDay(quote.followUpOn))}` : '—'}
    </td>
  </tr>`;
}

function renderStats() {
  const stats = computeStats(quotes, today);
  $('[data-stat="new"]').textContent = stats.new;
  const due = $('[data-stat="due"]');
  due.textContent = stats.due;
  due.dataset.level = stats.due ? 'bad' : '';
  $('[data-stat="sentAmount"]').textContent = formatMoney(stats.sentAmount, { round: true });
  $('[data-stat-label="sent"]').textContent = t(`${stats.sent} devis envoyé(s) en attente`);
  $('[data-stat="conversionRate"]').textContent =
    stats.conversionRate === null ? '—' : `${stats.conversionRate} %`;
  $('[data-stat="wonThisYearAmount"]').textContent = formatMoney(stats.wonThisYearAmount, {
    round: true,
  });

  document.querySelectorAll('[data-chip-count]').forEach((element) => {
    const count = quotes.filter((quote) => matchesStatus(quote, element.dataset.chipCount)).length;
    element.textContent = count;
  });
}

function renderList() {
  const list = filteredQuotes();
  const shown = list.slice(0, visibleCount);

  document.querySelectorAll('[data-status]').forEach((chip) => {
    chip.setAttribute('aria-pressed', String(chip.dataset.status === filters.statut));
  });

  $('[data-quotes-empty]').hidden = list.length > 0;
  $('[data-quotes-table]').hidden = list.length === 0;
  $('[data-quotes-body]').innerHTML = shown.map(quoteRow).join('');
  $('[data-show-more]').hidden = list.length <= shown.length;

  const count = $('[data-quotes-count]');
  count.hidden = false;
  count.textContent =
    list.length === quotes.length
      ? t(`${list.length} demande(s)`)
      : t(`${list.length} demande(s) sur ${quotes.length}`);
  $('[data-export]').disabled = list.length === 0;
}

/* --------------------------------------------------------------------------
   Interactions
   -------------------------------------------------------------------------- */

function initFilters() {
  $('[data-product-options]').insertAdjacentHTML(
    'beforeend',
    Object.entries(OPTION_LABELS.product)
      .map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`)
      .join(''),
  );

  document.querySelectorAll('[data-filter]').forEach((field) => {
    field.value = filters[field.dataset.filter];
    field.addEventListener('input', () => {
      filters[field.dataset.filter] = field.value;
      visibleCount = PAGE_SIZE;
      saveFiltersInUrl();
      renderList();
    });
  });

  $('[data-status-filter]').addEventListener('click', (event) => {
    const chip = event.target.closest('[data-status]');
    if (!chip) return;
    filters.statut = chip.dataset.status;
    visibleCount = PAGE_SIZE;
    saveFiltersInUrl();
    renderList();
  });

  $('[data-show-more]').addEventListener('click', () => {
    visibleCount += PAGE_SIZE;
    renderList();
  });

  $('[data-export]').addEventListener('click', () => {
    const blob = new Blob([quotesToCsv(filteredQuotes())], { type: 'text/csv;charset=utf-8' });
    const link = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob),
      download: `demandes-devis-${today}.csv`,
    });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  });
}

/* --------------------------------------------------------------------------
   Démarrage
   -------------------------------------------------------------------------- */

await requireSession();
showFlash($('[data-flash]'));
initFilters();
try {
  const data = await fetchQuotes();
  quotes = data.quotes.map((quote) => ({ ...quote, search: searchableText(quote) }));
  $('[data-quotes-loading]').hidden = true;
  renderStats();
  renderList();
} catch (error) {
  $('[data-quotes-loading]').hidden = true;
  const box = $('[data-quotes-error]');
  box.textContent = t(error.message);
  box.hidden = false;
}
