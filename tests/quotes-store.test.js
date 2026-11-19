import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { FileQuoteStore, parseCaCertificate } from '../lib/quotes/store.js';

const NOW = new Date('2026-11-19T09:30:00Z');
const input = {
  source: 'phone',
  profile: null,
  product: 'rail',
  name: 'Paul Durand',
  company: null,
  email: null,
  phone: '0553000000',
  postalCode: null,
  message: null,
  config: {},
};

describe('FileQuoteStore', () => {
  let dir;
  let store;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'devis-'));
    store = new FileQuoteStore({ file: join(dir, 'devis.json'), now: () => NOW });
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('creates a new request with a reference', async () => {
    const quote = await store.create(input, { author: 'jules' });
    assert.equal(quote.reference, 'DV-00001');
    assert.equal(quote.status, 'new');
  });

  it('records the creation in the history', async () => {
    const { id } = await store.create(input, { author: 'jules' });
    const { events } = await store.get(id);
    assert.deepEqual(
      events.map(({ kind, author }) => ({ kind, author })),
      [{ kind: 'created', author: 'jules' }],
    );
  });

  it('lists the most recent request first', async () => {
    await store.create(input);
    await store.create({ ...input, name: 'Second' });
    assert.deepEqual(
      (await store.list()).map((quote) => quote.name),
      ['Second', 'Paul Durand'],
    );
  });

  it('applies follow-up changes and keeps their history', async () => {
    const { id } = await store.create(input);
    const { quote, events } = await store.update(
      id,
      { status: 'sent', note: 'Envoyé par mail' },
      { author: 'jules' },
    );
    assert.equal(quote.followUpOn, '2026-11-26');
    assert.deepEqual(
      events.map((event) => event.kind),
      ['created', 'status', 'followUp', 'note'],
    );
  });

  it('returns null when updating a missing request', async () => {
    assert.equal(await store.update(99, { status: 'won' }, { author: 'jules' }), null);
  });

  it('counts only new requests', async () => {
    const { id } = await store.create(input);
    await store.create(input);
    await store.update(id, { status: 'in_progress' }, { author: 'jules' });
    assert.equal(await store.countNew(), 1);
  });

  it('deletes a request and its history', async () => {
    const { id } = await store.create(input);
    assert.equal(await store.remove(id), true);
    assert.equal(await store.get(id), null);
  });
});

describe('parseCaCertificate', () => {
  const pem = '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----\n';

  it('accepts a base64 encoded certificate', () => {
    assert.equal(parseCaCertificate(Buffer.from(pem).toString('base64')), pem);
  });

  it('accepts a PEM certificate with escaped line breaks', () => {
    assert.equal(parseCaCertificate(pem.replace(/\n/g, '\\n')), pem);
  });
});
