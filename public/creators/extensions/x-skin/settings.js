/* Pure local settings shared by the extension and its DarbyTools preview. */
(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DarbyXSkin = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  const KEY = 'darbyXSettings';
  const THEMES = Object.freeze({
    rose: Object.freeze({name:'Rose',background:'#f1e5e7',surface:'#fcf5f4',text:'#493039',muted:'#74535d',border:'#d8bbc3'}),
    lilac: Object.freeze({name:'Lilac',background:'#ede7f4',surface:'#faf6ff',text:'#41334f',muted:'#695674',border:'#cdbdda'}),
    night: Object.freeze({name:'Evening',background:'#172c32',surface:'#203a40',text:'#f1ead9',muted:'#b5c9c6',border:'#48615f'}),
    garden: Object.freeze({name:'Garden',background:'#eaf0e3',surface:'#f7f9f2',text:'#243d31',muted:'#4a6657',border:'#bdcebc'}),
    paper: Object.freeze({name:'Paper',background:'#eee9dc',surface:'#fbf8f0',text:'#303631',muted:'#5d685e',border:'#c7c9b8'})
  });
  const DEFAULTS = Object.freeze({enabled:true,theme:'rose',fontScale:1.1,lineHeight:1.6,hideRightRail:false,hideViews:false,reduceMotion:true});
  function number(value, fallback, min, max) {
    const parsed = typeof value === 'number' ? value : Number.NaN;
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
  }
  function sanitize(input) {
    const x = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    const boolean = name => typeof x[name] === 'boolean' ? x[name] : DEFAULTS[name];
    return {
      enabled:boolean('enabled'),
      theme:Object.prototype.hasOwnProperty.call(THEMES,x.theme) ? x.theme : DEFAULTS.theme,
      fontScale:number(x.fontScale, DEFAULTS.fontScale, 1, 1.4),
      lineHeight:number(x.lineHeight, DEFAULTS.lineHeight, 1.4, 2),
      hideRightRail:boolean('hideRightRail'),
      hideViews:boolean('hideViews'),
      reduceMotion:boolean('reduceMotion')
    };
  }
  return Object.freeze({KEY,THEMES,DEFAULTS,sanitize});
});
