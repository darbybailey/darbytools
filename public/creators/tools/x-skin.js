/* A working local preview and user-installed Chrome extension. */
DarbyKit.tool({
  did:'Your X Skin is ready to try.',minutes:0,by:'you',
  notes:[['What runs','A local color and readability preview, plus a downloadable Chrome extension.'],['Privacy','The extension saves only your settings in Chrome. It does not collect posts, messages or account data.'],['Install','You choose whether to load the unpacked extension. X may change its page selectors.']],
  mount(root,k) {
    const E=k.el,status=E('p',{role:'status','aria-live':'polite'});
    k.panel('A little breathing room for X',[
      E('p',{text:'Choose a palette and more comfortable text below. The download contains the complete extension source, ready to load yourself in Chrome.'}),
      E('a',{href:'./downloads/DarbyTools_X_Skin.zip',download:'DarbyTools_X_Skin.zip',class:'btn',text:'Download X Skin for Chrome'}),
      E('ol',{},[
        E('li',{text:'Unzip the download.'}),
        E('li',{text:'Open chrome://extensions, turn on Developer mode, and choose Load unpacked.'}),
        E('li',{text:'Select the DarbyTools_X_Skin folder. Reload x.com, then open X Skin from the Extensions menu.'})
      ]),
      E('p',{class:'hint',text:'Local installation only; this version has not been published to the Chrome Web Store. The preview below does not change your X account.'})
    ]);
    const style=E('link',{rel:'stylesheet',href:'./shared/x-skin-preview.css'});
    document.head.appendChild(style);
    function ready() {
      const S=DarbyXSkin;
      const theme=E('select',{id:'skin-theme'},Object.entries(S.THEMES).map(([id,colors])=>E('option',{value:id,text:colors.name})));
      const size=E('input',{id:'skin-size',type:'range',min:1,max:1.4,step:.05,value:1.1});
      const line=E('input',{id:'skin-line',type:'range',min:1.4,max:2,step:.1,value:1.6});
      const rail=E('input',{id:'skin-rail',type:'checkbox'}),views=E('input',{id:'skin-views',type:'checkbox'});
      const sizeOut=E('output',{for:'skin-size'}),lineOut=E('output',{for:'skin-line'});
      const viewText=E('p',{class:'x-skin-views',text:'Sample view count'});
      const sidebar=E('aside',{class:'x-skin-rail'},[E('strong',{text:'A quieter corner'}),E('p',{text:'This sample sidebar disappears when you ask it to.'})]);
      const sample=E('div',{class:'x-skin-sample',role:'region','aria-label':'Local style preview'},[
        E('article',{class:'x-skin-post'},[
          E('strong',{text:'A local preview'}),
          E('p',{class:'x-skin-post-text',text:'There is room to read slowly. Give your words a gentler background, a little more space, and a size that works for you.'}),
          viewText
        ]),sidebar
      ]);
      function update() {
        const settings=S.sanitize({theme:theme.value,fontScale:Number(size.value),lineHeight:Number(line.value),hideRightRail:rail.checked,hideViews:views.checked});
        const colors=S.THEMES[settings.theme];
        for (const name of ['background','surface','text','muted','border']) sample.style.setProperty('--x-preview-'+name,colors[name]);
        sample.style.setProperty('--x-preview-font',String(15*settings.fontScale)+'px');
        sample.style.setProperty('--x-preview-line',String(settings.lineHeight));
        sidebar.hidden=settings.hideRightRail;viewText.hidden=settings.hideViews;
        sample.classList.toggle('x-skin-one-column',settings.hideRightRail);
        sizeOut.value=Math.round(settings.fontScale*100)+'%';lineOut.value=settings.lineHeight.toFixed(1)+'×';
      }
      theme.value=S.DEFAULTS.theme;
      [theme,size,line,rail,views].forEach(node=>node.addEventListener('input',update));
      k.panel('Try the look',[
        E('div',{class:'x-skin-controls'},[
          E('label',{htmlFor:'skin-theme',text:'Palette'}),theme,
          E('label',{htmlFor:'skin-size'},['Post text size ',sizeOut]),size,
          E('label',{htmlFor:'skin-line'},['Line spacing ',lineOut]),line,
          E('label',{class:'x-skin-check'},[rail,' Hide the right sidebar']),
          E('label',{class:'x-skin-check'},[views,' Hide view-count links'])
        ]),sample,
        E('p',{class:'hint',text:'This is a local sample, not a screenshot of your feed. After installing, use the extension popup to save these preferences. Reduced animation is enabled there by default.'}),status
      ]);
      update();k.say(status,'Preview ready. Nothing has been installed.');
    }
    if (typeof DarbyXSkin !== 'undefined') ready();
    else {
      const script=E('script',{src:'./extensions/x-skin/settings.js'});
      script.onload=ready;
      script.onerror=()=>{k.say(status,'The local preview could not load. The extension download remains available.',true);root.appendChild(status);};
      document.head.appendChild(script);
    }
  }
});
