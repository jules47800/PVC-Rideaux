import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { findHtmlPages } from '../vite-plugins/pages.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(resolve(root, path), 'utf8');

describe('suivi des appels téléphoniques', () => {
  it('affiche le numéro dans chaque lien tel: (sinon Google Ads ne le remplace pas)', () => {
    const files = findHtmlPages(resolve(root, 'src'), { ignore: [resolve(root, 'src/admin')] });
    let count = 0;
    for (const file of files) {
      for (const [link] of readFileSync(file, 'utf8').matchAll(
        /<a\b[^>]*href="tel:[\s\S]*?<\/a>/g,
      )) {
        count += 1;
        assert.match(link, /\{\{ site\.phone \}\}/, `${file} : lien sans numéro affiché`);
      }
    }
    assert.ok(count > 10, `liens trouvés : ${count}`);
  });

  it('autorise le script de suivi d’appels Google dans la CSP', () => {
    const csp = read('vercel.json').match(/script-src [^;]+/)[0];
    assert.ok(csp.includes('https://www.gstatic.com/wcm/'));
    assert.ok(csp.includes('https://www.gstatic.com/call-tracking/'));
  });
});
