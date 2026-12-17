/* A new document per creator module ensures media and timers are released. */
(()=>{
  'use strict';
  const id=location.hash.slice(1);
  const item=window.DARBY_SITE.tools.find(t=>t.id===id);
  const byId=id=>document.getElementById(id);
  if(item){
    byId('home').hidden=true;
    byId('page').hidden=false;
    document.body.dataset.tool=item.id;
    document.title=item.name+' · DarbyTools';
    byId('pname').textContent=item.name;
    byId('psum').textContent=item.summary;
    byId('pstays').textContent='Your work stays on this device unless you share it or open another site.';
    byId('toolStatus').textContent=item.readiness_label;
    byId('toolStatus').dataset.state=item.readiness;
    const module=document.createElement('script');
    module.src=item.implementation.module;
    module.onerror=()=>{byId('tool').textContent='Unable to load this tool. Try reloading the page.'};
    document.body.append(module);
  }
  function route(){
    const target=location.hash.slice(1);
    if(item || window.DARBY_SITE.tools.some(t=>t.id===target))location.reload();
  }
  addEventListener('hashchange',route);
  document.addEventListener('click',e=>{
    const a=e.target.closest('a[href="#looks"]');
    if(a){e.preventDefault();byId('looks').scrollIntoView();}
  });
})();
