/**
 * Demandes de devis (espace d'édition).
 *
 *   GET    /api/admin/quotes               toutes les demandes  { quotes, users }
 *   GET    /api/admin/quotes?id=42         une demande et son historique  { quote, events, users }
 *   GET    /api/admin/quotes?count=new     nombre de nouvelles demandes  { count }
 *   POST   /api/admin/quotes               saisie manuelle  { quote: { source, name, … } }
 *   PATCH  /api/admin/quotes?id=42         suivi  { status?, amount?, followUpOn?, assignee?, contact?, note? }
 *   DELETE /api/admin/quotes?id=42         suppression définitive (droit à l'effacement)
 *
 * Stockage : lib/quotes/store.js (PostgreSQL en production).
 */
import { listUsernames, withSession } from '../../lib/admin/auth.js';
import { HttpError, handle, json, readJson } from '../../lib/http.js';
import { normalizePatch, quoteFromManualInput } from '../../lib/quotes/model.js';
import { requireQuoteStore } from '../../lib/quotes/store.js';

const MAX_BODY_BYTES = 20_000;

/** Identifiant de la demande (?id=42). */
function quoteId(request) {
  const value = new URL(request.url).searchParams.get('id') ?? '';
  if (!/^\d{1,12}$/.test(value)) throw new HttpError(400, 'Demande inconnue.');
  return Number(value);
}

const notFound = () => new HttpError(404, 'Demande introuvable : elle a peut-être été supprimée.');

function assertValid(errors) {
  if (Object.keys(errors).length) {
    throw new HttpError(422, errors.form ?? 'Certains champs sont à corriger.', { errors });
  }
}

export function GET(request) {
  return handle(() =>
    withSession(request, async () => {
      const store = requireQuoteStore();
      const params = new URL(request.url).searchParams;

      if (params.get('count') === 'new') return json({ ok: true, count: await store.countNew() });

      if (params.has('id')) {
        const found = await store.get(quoteId(request));
        if (!found) throw notFound();
        return json({ ok: true, ...found, users: listUsernames() });
      }

      return json({ ok: true, quotes: await store.list(), users: listUsernames() });
    }),
  );
}

export function POST(request) {
  return handle(() =>
    withSession(request, async ({ user }) => {
      const store = requireQuoteStore();
      const { quote: input } = await readJson(request, MAX_BODY_BYTES);
      const { quote, errors } = quoteFromManualInput(input ?? {});
      assertValid(errors);
      const created = await store.create(quote, { author: user });
      return json({ ok: true, quote: created }, 201);
    }),
  );
}

export function PATCH(request) {
  return handle(() =>
    withSession(request, async ({ user }) => {
      const store = requireQuoteStore();
      const id = quoteId(request);
      const { changes, errors } = normalizePatch(
        await readJson(request, MAX_BODY_BYTES),
        listUsernames(),
      );
      assertValid(errors);
      const updated = await store.update(id, changes, { author: user });
      if (!updated) throw notFound();
      return json({ ok: true, ...updated });
    }),
  );
}

export function DELETE(request) {
  return handle(() =>
    withSession(request, async () => {
      const removed = await requireQuoteStore().remove(quoteId(request));
      if (!removed) throw notFound();
      return json({ ok: true, message: 'Demande supprimée définitivement.' });
    }),
  );
}
