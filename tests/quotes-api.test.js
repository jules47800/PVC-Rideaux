/**
 * Parcours complet : formulaire du site (api/send.js) → enregistrement →
 * suivi dans l'espace d'édition (api/admin/quotes.js), stockage dans un fichier temporaire.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it, mock } from 'node:test';

import { sessionCookie } from '../lib/admin/auth.js';

const ORIGIN = 'http://localhost:5173';
let dir;
let send;
let quotes;
let cookie;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'devis-api-'));
  Object.assign(process.env, {
    QUOTES_FILE: join(dir, 'devis.json'),
    ADMIN_USERS: 'jules:empreinte-inutile-ici,emmanuelle:x',
    ADMIN_SECRET: 'secret-de-test-suffisamment-long-0123456789',
  });
  delete process.env.DATABASE_URL;
  delete process.env.VERCEL;
  delete process.env.SMTP_HOST;
  mock.method(console, 'info', () => {}); // e-mail simulé affiché dans le terminal

  send = await import('../api/send.js');
  quotes = await import('../api/admin/quotes.js');
  cookie = sessionCookie(new Request(ORIGIN), 'jules').split(';')[0];
});

after(() => {
  mock.restoreAll();
  rmSync(dir, { recursive: true, force: true });
});

const adminRequest = (path, { method = 'GET', body, withCookie = true } = {}) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      Origin: ORIGIN,
      ...(withCookie && { Cookie: cookie }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });

function siteQuoteRequest() {
  const form = new FormData();
  Object.entries({
    form_type: 'devis',
    profile: 'particulier',
    product: 'rail',
    rail_length: '2400',
    name: 'Claire Petit',
    email: 'claire@example.fr',
    postal_code: '33000',
    consent: 'oui',
  }).forEach(([name, value]) => form.append(name, value));
  return new Request(`${ORIGIN}/api/send`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'X-Forwarded-For': '203.0.113.7' },
    body: form,
  });
}

describe('quote requests API', () => {
  let id;

  it('stores a quote request sent from the website', async () => {
    const response = await send.POST(siteQuoteRequest());
    assert.equal(response.status, 200);

    const { quotes: list } = await (await quotes.GET(adminRequest('/api/admin/quotes'))).json();
    assert.equal(list.length, 1);
    assert.equal(list[0].config.rail_length, '2400');
    id = list[0].id;
  });

  it('lists the team accounts for assignment', async () => {
    const data = await (await quotes.GET(adminRequest(`/api/admin/quotes?id=${id}`))).json();
    assert.deepEqual(data.users, ['jules', 'emmanuelle']);
  });

  it('counts new requests for the menu badge', async () => {
    const data = await (await quotes.GET(adminRequest('/api/admin/quotes?count=new'))).json();
    assert.equal(data.count, 1);
  });

  it('updates the follow-up and names the author in the history', async () => {
    const response = await quotes.PATCH(
      adminRequest(`/api/admin/quotes?id=${id}`, {
        method: 'PATCH',
        body: { status: 'sent', amount: '480', assignee: 'emmanuelle' },
      }),
    );
    const data = await response.json();
    assert.equal(data.quote.amount, 480);
    assert.ok(
      data.events.filter((event) => event.kind !== 'created').every((e) => e.author === 'jules'),
    );
  });

  it('answers 422 with field errors for an invalid change', async () => {
    const response = await quotes.PATCH(
      adminRequest(`/api/admin/quotes?id=${id}`, { method: 'PATCH', body: { amount: 'beaucoup' } }),
    );
    assert.equal(response.status, 422);
    assert.ok((await response.json()).errors.amount);
  });

  it('creates a request entered by hand', async () => {
    const response = await quotes.POST(
      adminRequest('/api/admin/quotes', {
        method: 'POST',
        body: { quote: { source: 'phone', name: 'Marc Leroy', phone: '0612345678' } },
      }),
    );
    assert.equal(response.status, 201);
    assert.equal((await response.json()).quote.source, 'phone');
  });

  it('refuses access without a session', async () => {
    const response = await quotes.GET(adminRequest('/api/admin/quotes', { withCookie: false }));
    assert.equal(response.status, 401);
  });

  it('refuses changes coming from another site', async () => {
    const request = new Request(`${ORIGIN}/api/admin/quotes?id=${id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie, Origin: 'https://attaquant.example' },
    });
    assert.equal((await quotes.DELETE(request)).status, 403);
  });

  it('deletes a request permanently', async () => {
    const response = await quotes.DELETE(
      adminRequest(`/api/admin/quotes?id=${id}`, { method: 'DELETE' }),
    );
    assert.equal(response.status, 200);
    const missing = await quotes.GET(adminRequest(`/api/admin/quotes?id=${id}`));
    assert.equal(missing.status, 404);
  });
});
