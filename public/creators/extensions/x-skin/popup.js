(function() {
  'use strict';
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const S = DarbyXSkin, byId = id => document.getElementById(id);
  const fields = Object.keys(S.DEFAULTS);
  function outputs() {
    byId('fontValue').value = Math.round(Number(byId('fontScale').value)*100)+'%';
    byId('lineValue').value = Number(byId('lineHeight').value).toFixed(1)+'×';
  }
  function display(input) {
    const settings = S.sanitize(input);
    fields.forEach(name => {
      const field = byId(name);
      if (field.type === 'checkbox') field.checked = settings[name];
      else field.value = String(settings[name]);
    });
    outputs();
  }
  function read() {
    const value = {};
    fields.forEach(name => {
      const field = byId(name);
      value[name] = field.type === 'checkbox' ? field.checked : field.type === 'range' ? Number(field.value) : field.value;
    });
    return S.sanitize(value);
  }
  async function save(settings) {
    try {
      await api.storage.local.set({[S.KEY]:S.sanitize(settings)});
      byId('status').textContent = 'Saved locally. Open x.com tabs update now.';
    } catch (_) {
      byId('status').textContent = 'Could not save. Your previous settings are unchanged.';
    }
  }
  display(S.DEFAULTS);
  api.storage.local.get(S.KEY).then(value => display(value[S.KEY])).catch(() => {
    byId('status').textContent = 'Could not read settings. Press Save to try again.';
  });
  byId('settings').addEventListener('submit',event => { event.preventDefault(); save(read()); });
  byId('reset').addEventListener('click',() => { display(S.DEFAULTS); save(S.DEFAULTS); });
  byId('fontScale').addEventListener('input',outputs);
  byId('lineHeight').addEventListener('input',outputs);
})();
