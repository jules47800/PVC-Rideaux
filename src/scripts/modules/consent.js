/**
 * Bandeau de consentement aux cookies (CNIL) relié au Consent Mode v2 de Google.
 *
 * - Affiché tant qu'aucun choix valable n'est enregistré (6 mois, puis redemandé).
 * - Premier niveau : « Accepter » mis en avant, « Continuer sans accepter » (lien de refus admis par la
 *   CNIL) et « Personnaliser ». Le bandeau ne bloque pas la navigation.
 * - Second niveau : mesure d'audience et publicité, décochées par défaut.
 * - Tout bouton [data-consent-open] (pied de page) rouvre les réglages.
 *
 * Le refus par défaut est posé par public/gtm.js avant le chargement de Google Tag Manager, qui lit
 * la même clé de stockage : ce module ne fait que mettre à jour le consentement.
 */
const STORAGE_KEY = 'isorideaux-consent';
const MAX_AGE = 1000 * 60 * 60 * 24 * 182;

function readChoice() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return saved && Date.now() - saved.date < MAX_AGE ? saved : null;
  } catch {
    return null;
  }
}

function applyChoice({ analytics, ads }) {
  const choice = { analytics, ads, date: Date.now() };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
  } catch {
    // Stockage indisponible (navigation privée stricte) : le choix vaut pour la page en cours.
  }

  const adsState = ads ? 'granted' : 'denied';
  window.gtag?.('consent', 'update', {
    ad_storage: adsState,
    ad_user_data: adsState,
    ad_personalization: adsState,
    analytics_storage: analytics ? 'granted' : 'denied',
  });
  window.dataLayer?.push({
    event: 'consent_update',
    consent_analytics: analytics,
    consent_ads: ads,
  });
}

const TEMPLATE = `
  <div class="consent__inner">
    <button type="button" class="consent__skip" data-consent="refuse">Continuer sans accepter <span aria-hidden="true">→</span></button>
    <p class="consent__title" id="consent-title">Un site plus utile, avec votre accord</p>
    <p class="consent__text">
      Avec votre accord, nous mesurons la fréquentation du site et l’efficacité de nos annonces Google, pour
      améliorer nos pages et ne vous montrer que des annonces utiles. Vous pouvez changer d’avis à tout moment
      depuis « Gestion des cookies », en bas de page.
      <a href="/mentions-legales/#cookies">En savoir plus</a>
    </p>

    <div class="consent__prefs" data-consent-prefs hidden>
      <label class="consent__option">
        <input type="checkbox" name="analytics" />
        <span><strong>Mesure d’audience</strong> Savoir quelles pages sont consultées, pour améliorer le site.</span>
      </label>
      <label class="consent__option">
        <input type="checkbox" name="ads" />
        <span><strong>Publicité</strong> Mesurer l’efficacité de nos annonces Google et vous en montrer de plus pertinentes.</span>
      </label>
    </div>

    <div class="consent__actions" data-consent-main>
      <button type="button" class="btn btn--primary" data-consent="accept">Accepter</button>
      <button type="button" class="btn btn--secondary" data-consent="customize">Personnaliser</button>
    </div>
    <div class="consent__actions" data-consent-save hidden>
      <button type="button" class="btn btn--primary" data-consent="accept">Tout accepter</button>
      <button type="button" class="btn btn--secondary" data-consent="save">Enregistrer mes choix</button>
    </div>
  </div>
`;

export function initConsent() {
  let banner = null;

  const close = () => {
    banner?.remove();
    banner = null;
  };

  const open = ({ customize = false } = {}) => {
    if (!banner) {
      banner = document.createElement('section');
      banner.className = 'consent';
      banner.setAttribute('aria-labelledby', 'consent-title');
      banner.innerHTML = TEMPLATE;
      const skipLink = document.querySelector('.skip-link');
      if (skipLink) skipLink.after(banner);
      else document.body.prepend(banner);

      banner.addEventListener('click', (event) => {
        const action = event.target.closest('[data-consent]')?.dataset.consent;
        if (action === 'accept') {
          applyChoice({ analytics: true, ads: true });
          close();
        } else if (action === 'refuse') {
          applyChoice({ analytics: false, ads: false });
          close();
        } else if (action === 'save') {
          applyChoice({
            analytics: banner.querySelector('[name="analytics"]').checked,
            ads: banner.querySelector('[name="ads"]').checked,
          });
          close();
        } else if (action === 'customize') {
          showPrefs();
        }
      });
    }
    if (customize) showPrefs();
  };

  const showPrefs = () => {
    const saved = readChoice();
    banner.querySelector('[name="analytics"]').checked = Boolean(saved?.analytics);
    banner.querySelector('[name="ads"]').checked = Boolean(saved?.ads);
    banner.querySelector('[data-consent-prefs]').hidden = false;
    banner.querySelector('[data-consent-main]').hidden = true;
    banner.querySelector('[data-consent-save]').hidden = false;
    banner.querySelector('[name="analytics"]').focus();
  };

  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-consent-open]')) open({ customize: true });
  });

  if (!readChoice()) open();
}
