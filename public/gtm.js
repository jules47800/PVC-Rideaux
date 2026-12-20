/**
 * Google Tag Manager + Consent Mode v2.
 *
 * Chargé depuis un fichier et non en ligne : la Content-Security-Policy (vercel.json) refuse les
 * scripts en ligne. L'identifiant du conteneur vient de site.config.js (`gtmId`), via l'attribut
 * data-gtm-id de la balise <script> (src/partials/head.html).
 *
 * - Consentement : tout est refusé par défaut, AVANT le chargement de GTM. Les balises Google
 *   (mode « avancé ») n'envoient alors que des signaux sans cookie, qui servent à modéliser les
 *   conversions. Le choix enregistré par le bandeau (src/scripts/modules/consent.js, même clé de
 *   stockage) est appliqué aussitôt ; le bandeau met ensuite le consentement à jour.
 * - `gtm.start` / `gtm.js` : événement d'initialisation qui déclenche les balises « Toutes les pages ».
 * - Page /merci/ : envoie l'événement `generate_lead` (paramètre `form_type` : devis ou contact),
 *   à utiliser comme déclencheur des conversions Google Ads dans GTM. Transmet aussi à la balise
 *   Google l'e-mail et le téléphone saisis (`user_data`, suivi avancé des conversions), laissés en
 *   sessionStorage par src/scripts/modules/forms.js : la balise les hache et ne les envoie qu'avec
 *   l'accord « publicité ».
 * - Rien n'est chargé en local (localhost), pour ne pas fausser les statistiques.
 */
(function (w, d) {
  var STORAGE_KEY = 'isorideaux-consent';
  var MAX_AGE = 1000 * 60 * 60 * 24 * 182; // choix valable 6 mois, puis redemandé

  var script = d.currentScript;
  var id = script && script.dataset.gtmId;
  if (!id || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(w.location.hostname)) return;

  w.dataLayer = w.dataLayer || [];
  w.gtag = function () {
    w.dataLayer.push(arguments);
  };

  w.gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
    functionality_storage: 'granted',
    security_storage: 'granted',
    wait_for_update: 500,
  });
  w.gtag('set', 'ads_data_redaction', true);
  w.gtag('set', 'url_passthrough', true);

  try {
    var saved = JSON.parse(w.localStorage.getItem(STORAGE_KEY));
    if (saved && Date.now() - saved.date < MAX_AGE) {
      var ads = saved.ads ? 'granted' : 'denied';
      w.gtag('consent', 'update', {
        ad_storage: ads,
        ad_user_data: ads,
        ad_personalization: ads,
        analytics_storage: saved.analytics ? 'granted' : 'denied',
      });
    }
  } catch (error) {
    // Stockage indisponible ou valeur illisible : le refus par défaut s'applique.
  }

  var merci = /^\/merci\/?$/.test(w.location.pathname);
  if (merci) {
    try {
      var lead = JSON.parse(w.sessionStorage.getItem('isorideaux-lead'));
      w.sessionStorage.removeItem('isorideaux-lead');
      if (lead && lead.email) w.gtag('set', 'user_data', lead);
    } catch (error) {
      // Stockage indisponible : la conversion est comptée sans coordonnées.
    }
  }

  w.gtag('js', new Date());
  w.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });

  if (merci) {
    var demande = new URLSearchParams(w.location.search).get('demande');
    w.dataLayer.push({
      event: 'generate_lead',
      form_type: demande === 'contact' ? 'contact' : 'devis',
    });
  }

  var gtm = d.createElement('script');
  gtm.async = true;
  gtm.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(id);
  d.head.appendChild(gtm);
})(window, document);
