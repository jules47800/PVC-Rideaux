import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  addDays,
  applyChanges,
  computeStats,
  configEntries,
  isDue,
  isValidDay,
  newQuoteRecord,
  normalizePatch,
  quoteFromManualInput,
  quoteFromSiteForm,
  quoteReference,
  quotesToCsv,
} from '../lib/quotes/model.js';

const NOW = new Date('2026-11-19T09:30:00Z');

const siteForm = {
  profile: 'pro',
  product: 'kit',
  width: '1200',
  height: '2100',
  quantity: '2',
  pvc_format: '300x3',
  pvc_type: 'standard',
  name: 'Jeanne Martin',
  company: 'Froid 47',
  email: 'jeanne@example.fr',
  phone: '06 12 34 56 78',
  postal_code: '47800',
  message: 'Pour deux quais.',
  consent: 'oui',
};

const quote = (overrides = {}) => ({
  id: 1,
  reference: 'DV-00001',
  ...newQuoteRecord(quoteFromSiteForm(siteForm), NOW),
  ...overrides,
});

describe('quoteReference', () => {
  it('pads the identifier to five digits', () => {
    assert.equal(quoteReference(42), 'DV-00042');
  });
});

describe('quoteFromSiteForm', () => {
  it('separates contact details from the product configuration', () => {
    const result = quoteFromSiteForm(siteForm);
    assert.equal(result.postalCode, '47800');
    assert.deepEqual(result.config, {
      width: '1200',
      height: '2100',
      quantity: '2',
      pvc_format: '300x3',
      pvc_type: 'standard',
    });
  });

  it('does not keep the consent checkbox', () => {
    assert.equal('consent' in quoteFromSiteForm(siteForm).config, false);
  });
});

describe('configEntries', () => {
  it('lists the configuration with readable labels in form order', () => {
    assert.deepEqual(configEntries(quote()).slice(0, 2), [
      ['Largeur (mm)', '1200'],
      ['Hauteur (mm)', '2100'],
    ]);
    assert.deepEqual(configEntries(quote()).at(-1), ['Matière', 'Standard transparent']);
  });
});

describe('quoteFromManualInput', () => {
  it('accepts a phone request with a name and a phone number', () => {
    const { errors, quote: result } = quoteFromManualInput({
      source: 'phone',
      name: 'Paul Durand',
      phone: '05 53 00 00 00',
    });
    assert.deepEqual(errors, {});
    assert.equal(result.email, null);
  });

  it('requires an email address or a phone number', () => {
    const { errors } = quoteFromManualInput({ source: 'phone', name: 'Paul Durand' });
    assert.ok(errors.email);
  });

  it('requires the customer name', () => {
    const { errors } = quoteFromManualInput({ source: 'email', email: 'a@b.fr' });
    assert.ok(errors.name);
  });

  it('refuses the website as a manual source', () => {
    const { errors } = quoteFromManualInput({ source: 'site', name: 'Paul', email: 'a@b.fr' });
    assert.ok(errors.source);
  });
});

describe('normalizePatch', () => {
  it('reads a French formatted amount', () => {
    assert.equal(normalizePatch({ amount: '1 250,50 €' }).changes.amount, 1250.5);
  });

  it('clears the amount when the field is empty', () => {
    assert.equal(normalizePatch({ amount: '' }).changes.amount, null);
  });

  it('rejects an unreadable amount', () => {
    assert.ok(normalizePatch({ amount: '12abc' }).errors.amount);
  });

  it('rejects an unknown status', () => {
    assert.ok(normalizePatch({ status: 'archived' }).errors.status);
  });

  it('only assigns existing accounts', () => {
    assert.ok(normalizePatch({ assignee: 'inconnu' }, ['emmanuelle']).errors.assignee);
    assert.equal(
      normalizePatch({ assignee: 'emmanuelle' }, ['emmanuelle']).changes.assignee,
      'emmanuelle',
    );
  });

  it('rejects an impossible follow-up date', () => {
    assert.ok(normalizePatch({ followUpOn: '2026-02-30' }).errors.followUpOn);
  });

  it('rejects an empty request', () => {
    assert.ok(normalizePatch({}).errors.form);
  });

  it('rejects an empty note', () => {
    assert.ok(normalizePatch({ note: '   ' }).errors.note);
  });
});

describe('applyChanges', () => {
  it('schedules a follow-up seven days after the quote is sent', () => {
    const { quote: next } = applyChanges(
      quote(),
      { status: 'sent' },
      { author: 'jules', now: NOW },
    );
    assert.equal(next.followUpOn, '2026-11-26');
  });

  it('keeps a follow-up date chosen by the team', () => {
    const { quote: next } = applyChanges(
      quote(),
      { status: 'sent', followUpOn: '2026-12-01' },
      { author: 'jules', now: NOW },
    );
    assert.equal(next.followUpOn, '2026-12-01');
  });

  it('records one history event per real change', () => {
    const { events } = applyChanges(
      quote(),
      { status: 'in_progress', amount: null, assignee: 'jules' },
      { author: 'jules', now: NOW },
    );
    assert.deepEqual(
      events.map((event) => event.kind),
      ['status', 'assignee'],
    );
  });

  it('records nothing when nothing changes', () => {
    const { events, quote: next } = applyChanges(
      quote(),
      { status: 'new' },
      { author: 'jules', now: NOW },
    );
    assert.equal(events.length, 0);
    assert.equal(next.updatedAt, quote().updatedAt);
  });

  it('remembers the previous contact details', () => {
    const { events } = applyChanges(
      quote(),
      { contact: { email: 'j.martin@example.fr', name: 'Jeanne Martin' } },
      { author: 'jules', now: NOW },
    );
    assert.deepEqual(events[0].data, {
      fields: ['email'],
      from: { email: 'jeanne@example.fr' },
    });
  });
});

describe('isDue', () => {
  it('flags open requests whose follow-up date has passed', () => {
    assert.equal(isDue(quote({ status: 'sent', followUpOn: '2026-11-18' }), '2026-11-19'), true);
  });

  it('ignores closed requests', () => {
    assert.equal(isDue(quote({ status: 'won', followUpOn: '2026-11-18' }), '2026-11-19'), false);
  });
});

describe('computeStats', () => {
  it('computes the conversion rate from won and lost requests', () => {
    const stats = computeStats(
      [
        quote({ status: 'won', amount: 1000, statusChangedAt: '2026-03-01T10:00:00Z' }),
        quote({ status: 'lost' }),
        quote({ status: 'lost' }),
        quote({ status: 'lost' }),
        quote({ status: 'new' }),
      ],
      '2026-11-19',
    );
    assert.equal(stats.conversionRate, 25);
    assert.equal(stats.wonThisYearAmount, 1000);
  });

  it('has no conversion rate before any decision', () => {
    assert.equal(computeStats([quote()], '2026-11-19').conversionRate, null);
  });
});

describe('dates', () => {
  it('rejects 30 February', () => {
    assert.equal(isValidDay('2026-02-30'), false);
  });

  it('adds days across a month boundary', () => {
    assert.equal(addDays('2026-11-28', 7), '2026-12-05');
  });
});

describe('quotesToCsv', () => {
  const csv = quotesToCsv([quote({ message: 'Dit "urgent"; merci', company: '=HYPERLINK("x")' })]);

  it('starts with a BOM and uses semicolons for Excel', () => {
    assert.ok(csv.startsWith('﻿Référence;Reçue le;'));
  });

  it('escapes quotes and separators', () => {
    assert.ok(csv.includes('"Dit ""urgent""; merci"'));
  });

  it('neutralises spreadsheet formulas', () => {
    assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  });
});
