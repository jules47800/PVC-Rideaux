import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { leadUserData } from '../src/scripts/modules/forms.js';

const form = (fields) => ({
  elements: { namedItem: (name) => (name in fields ? { value: fields[name] } : null) },
});

describe('coordonnées pour le suivi avancé des conversions', () => {
  it('met le téléphone français au format international', () => {
    assert.deepEqual(leadUserData(form({ email: ' a@b.fr ', phone: '06 12 34 56 78' })), {
      email: 'a@b.fr',
      phone_number: '+33612345678',
    });
    assert.equal(
      leadUserData(form({ email: 'a@b.fr', phone: '0033 6 12 34 56 78' })).phone_number,
      '+33612345678',
    );
    assert.equal(
      leadUserData(form({ email: 'a@b.fr', phone: '+32 470 12 34 56' })).phone_number,
      '+32470123456',
    );
  });

  it('ignore un téléphone absent ou illisible, et un formulaire sans e-mail', () => {
    assert.deepEqual(leadUserData(form({ email: 'a@b.fr', phone: '12' })), { email: 'a@b.fr' });
    assert.deepEqual(leadUserData(form({ email: 'a@b.fr' })), { email: 'a@b.fr' });
    assert.equal(leadUserData(form({ email: '  ', phone: '0612345678' })), null);
  });
});
