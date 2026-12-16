/**
 * Transmet le contexte de la page au configurateur de devis pour le
 * pré-remplir (et sauter les questions déjà connues) :
 *   - `<body data-space="pro|particulier">`  → paramètre `profil` ;
 *   - `<body data-product="kit|soudure|…">` → paramètre `produit`.
 * Il est ajouté aux liens vers /devis/ et, en champ caché, aux mini-formulaires
 * d'estimation (action="/devis/"), sauf s'ils le précisent déjà.
 */
export function contextualizeQuoteLinks() {
  const context = Object.entries({
    profil: document.body.dataset.space,
    produit: document.body.dataset.product,
  }).filter(([, value]) => value);
  if (!context.length) return;

  document.querySelectorAll('a[href^="/devis/"]').forEach((link) => {
    const url = new URL(link.getAttribute('href'), window.location.origin);
    context.forEach(([name, value]) => {
      if (!url.searchParams.has(name)) url.searchParams.set(name, value);
    });
    link.setAttribute('href', `${url.pathname}${url.search}${url.hash}`);
  });

  // Lanières, rouleaux, rail : pas de largeur × hauteur de porte à convertir,
  // le configurateur demande la longueur, le métrage ou les sections.
  const sizedByOpening = !['lanieres', 'rouleaux', 'rail'].includes(document.body.dataset.product);

  document.querySelectorAll('form[action="/devis/"]').forEach((form) => {
    if (!sizedByOpening) form.querySelector('.cta-quote__fields, .quick-quote__fields')?.remove();
    context.forEach(([name, value]) => {
      if (form.elements.namedItem(name)) return;
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      form.append(input);
    });
  });
}
