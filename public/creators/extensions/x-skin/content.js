(function() {
  'use strict';
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const S = DarbyXSkin;
  const attributes = ['data-darby-x-enabled','data-darby-x-theme','data-darby-x-quiet-rail','data-darby-x-quiet-views','data-darby-x-reduced-motion'];
  const properties = ['--darby-x-background','--darby-x-surface','--darby-x-text','--darby-x-muted','--darby-x-border','--darby-x-font','--darby-x-line'];
  let current = S.sanitize({enabled:false});
  function apply() {
    const page = document.documentElement;
    if (!page) return;
    if (!current.enabled) {
      attributes.forEach(name => page.removeAttribute(name));
      properties.forEach(name => page.style.removeProperty(name));
      return;
    }
    const colors = S.THEMES[current.theme];
    page.setAttribute('data-darby-x-enabled','true');
    page.setAttribute('data-darby-x-theme',current.theme);
    page.setAttribute('data-darby-x-quiet-rail',String(current.hideRightRail));
    page.setAttribute('data-darby-x-quiet-views',String(current.hideViews));
    page.setAttribute('data-darby-x-reduced-motion',String(current.reduceMotion));
    for (const name of ['background','surface','text','muted','border']) page.style.setProperty('--darby-x-'+name,colors[name]);
    page.style.setProperty('--darby-x-font',String(15*current.fontScale)+'px');
    page.style.setProperty('--darby-x-line',String(current.lineHeight));
  }
  // Register first so a settings update cannot be lost while the initial read resolves.
  let changed = false;
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !Object.prototype.hasOwnProperty.call(changes,S.KEY)) return;
    changed = true;
    current = S.sanitize(changes[S.KEY].newValue);
    apply();
  });
  api.storage.local.get(S.KEY).then(saved => {
    if (!changed) current = S.sanitize(saved[S.KEY]);
    apply();
  }).catch(() => {
    // A settings failure leaves the site unchanged.
    if (!changed) current = S.sanitize({enabled:false});
    apply();
  });
  if (!document.documentElement) document.addEventListener('DOMContentLoaded',apply,{once:true});
})();
