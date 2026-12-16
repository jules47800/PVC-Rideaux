import assert from 'node:assert/strict';
import { it } from 'node:test';

import { checkCredentials, hashPassword, listUsernames } from '../lib/admin/auth.js';

it('ADMIN_USERS_2 ajoute des comptes sans toucher à ceux d’ADMIN_USERS', async () => {
  process.env.ADMIN_USERS = `jules:${await hashPassword('ancien-jules')}`;
  delete process.env.ADMIN_USERS_2;
  assert.deepEqual(listUsernames(), ['jules']);

  process.env.ADMIN_USERS_2 = `emmanuelle:${await hashPassword('nouveau-compte')}`;
  assert.deepEqual(listUsernames(), ['jules', 'emmanuelle']);
  assert.equal(await checkCredentials('jules', 'ancien-jules'), true);
  assert.equal(await checkCredentials('emmanuelle', 'nouveau-compte'), true);
  assert.equal(await checkCredentials('emmanuelle', 'ancien-jules'), false);
});
