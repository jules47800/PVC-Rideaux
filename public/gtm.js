/**
 * Google Tag Manager.
 *
 * Chargé depuis un fichier et non en ligne : la Content-Security-Policy (vercel.json) refuse les
 * scripts en ligne. L'identifiant du conteneur vient de site.config.js (`gtmId`), via l'attribut
 * data-gtm-id de la balise <script> (src/partials/head.html).
 *
 * - `gtm.start` / `gtm.js` : événement d'initialisation qui déclenche les balises « Toutes les pages ».
 * - Page /merci/ : envoie l'événement `generate_lead` (paramètre `form_type` : devis ou contact),
 *   à utiliser comme déclencheur des conversions Google Ads dans GTM.
 * - Rien n'est chargé en local (localhost), pour ne pas fausser les statistiques.
 */
(function (w, d) {
  var script = d.currentScript;
  var id = script && script.dataset.gtmId;
  if (!id || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(w.location.hostname)) return;

  w.dataLayer = w.dataLayer || [];
  w.gtag = function () {
    w.dataLayer.push(arguments);
  };
  w.gtag('js', new Date());
  w.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });

  if (/^\/merci\/?$/.test(w.location.pathname)) {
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
