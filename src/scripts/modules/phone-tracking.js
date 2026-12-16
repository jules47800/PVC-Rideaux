/**
 * Mesure des clics sur le numéro de téléphone (liens tel:).
 *
 * Pousse l'événement `phone_click` dans le dataLayer, avec l'emplacement du lien (`link_location`),
 * à utiliser comme déclencheur dans Google Tag Manager. Il compte les intentions d'appel de tous les
 * visiteurs ; les appels réellement passés depuis une annonce sont comptés par la balise Google Ads
 * « Appels depuis le site », qui remplace le numéro affiché (voir README, « Conversion »).
 *
 * En local, GTM n'est pas chargé (public/gtm.js) : rien n'est envoyé.
 */
const LOCATIONS = [
  ['.mobile-cta', 'barre_mobile'],
  ['.mobile-menu', 'menu_mobile'],
  ['.funnel-header', 'en_tete_devis'],
  ['.topbar, .site-header', 'en_tete'],
  ['.site-footer', 'pied_de_page'],
];

export function phoneLinkLocation(link) {
  return LOCATIONS.find(([selector]) => link.closest(selector))?.[1] ?? 'contenu';
}

export function initPhoneTracking() {
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href^="tel:"]');
    if (!link) return;
    window.dataLayer?.push({ event: 'phone_click', link_location: phoneLinkLocation(link) });
  });
}
