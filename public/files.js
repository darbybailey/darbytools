/* Browser-local file inventory, text extraction and photo review. */
(() => {
  'use strict';
  const MiB = 1024 * 1024;
  const showBytes = bytes => bytes < 1024 ? bytes+' bytes' : bytes < MiB ?
    (bytes/1024).toFixed(1)+' KiB' : (bytes/MiB).toFixed(2)+' MiB';
  const text = (id,label,extra) => [id,label,{type:'textarea',rows:6,maxlength:100000,...extra}];

  Darby.form({
    id:'paperwork-reader',name:'Paperwork Reader',category:'Files',icon:'paper',
    description:'Pull possible dates, amounts and requests from pasted text, with the original line numbers.',
    keywords:'letter deadline appointment dollar amount extract dates payments',
    title:'Paste a letter or notice',go:'Find details',result:'Lines to review',
    fields:[text('letter','Text to review',{required:true,rows:9,hint:'Paste plain text. This checks patterns and keywords, so verify each line against the original.'}),
      ['words','Also look for these words',{maxlength:200,hint:'Optional. Separate terms with commas.'}]],
    sample:{letter:'Community garden workshops\nPlease register by March 14, 2027.\nMaterials cost $18.50 per person.\nBring gloves on 2027-03-20.\nMeet at the greenhouse.',words:'greenhouse'},
    build(v) {
      const terms = v.words.toLowerCase().split(',').map(s=>s.trim()).filter(Boolean);
      const groups = [
        ['Possible dates',s=>/\b(?:\d{4}-\d\d?-\d\d?|\d{1,2}[/.\-]\d{1,2}(?:[/.\-]\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/i.test(s)],
        ['Possible amounts',s=>/(?:[$£€¥]\s*\d|\b(?:USD|EUR|GBP|CAD)\s*\d|\d\s*(?:dollars?|euros?|pounds?|USD|EUR|GBP|CAD)\b)/i.test(s)],
        ['Possible requests',s=>/\b(please|bring|submit|sign|complete|return|must|call|respond|reply|send|due|register|confirm|required|deadline|pay)\b/i.test(s)]
      ];
      if (terms.length) groups.push(['Your words',s=>terms.some(t=>s.toLowerCase().includes(t))]);
      const lines = v.letter.split(/\r?\n/);
      return groups.map(([name,test])=>{
        const found = lines.flatMap((s,i)=>test(s)?['Line '+(i+1)+' · '+s.trim()]:[]);
        return name+' ('+found.length+')\n'+(found.join('\n')||'No matching lines.');
      }).join('\n\n')+'\n\nCheck dates, currencies and instructions against the source.';
    }
  });

  Darby.add({
    id:'memory-keeper',name:'Memory Keeper',category:'Files',icon:'folder',
    description:'Check your files for exact duplicates and save an inventory with SHA-256 hashes.',
    keywords:'backup archive match exact file compare list digest checksum verify',
    mount(ui) {
      const {button,el,field,actions,panel,say,status,download}=ui;
      const pick=field('archive','Choose one or more files',{type:'file',multiple:true,hint:'Up to 500 files, 64 MiB per file and 512 MiB total. Each file is checked separately. Nothing is deleted.'});
      const find=field('filter','Find filenames',{maxlength:150,type:'search',placeholder:'Search this inventory'});
      const msg=status(), prog=el('progress',{max:1,value:0,hidden:true,'aria-label':'Files checked'});
      const contents=el('div',{class:'stack'});
      let generation=0, inventory=[];
      const save=button('Save full inventory',()=>download('file-inventory.json',JSON.stringify({format:'file-inventory/1',files:inventory},null,2),'application/json'));
      const preview=panel('Your inventory',find.group,contents,actions(save),el('small',{text:'Projects save only your filter. Download the inventory separately.'}));
      preview.hidden=true;
      function display() {
        const matches=inventory.filter(f=>f.name.toLowerCase().includes(find.value.trim().toLowerCase()));
        const counts=new Map();
        for (const f of inventory) counts.set(f.sha256,(counts.get(f.sha256)||0)+1);
        const groups=[...counts.values()].filter(n=>n>1).length;
        contents.replaceChildren(el('p',{class:'metric',text:groups+' duplicate '+(groups===1?'group':'groups')}),
          el('p',{class:'hint',text:matches.length+' of '+inventory.length+' files. Hash counts refer to the full inventory. The export contains filenames and timestamps.'}));
        for (const f of matches.slice(0,60)) {
          const n=counts.get(f.sha256);
          contents.append(el('details',{},el('summary',{text:f.name+' · '+showBytes(f.bytes)+(n>1?' · '+n+' copies':'')}),
            el('p',{text:'SHA-256 · '+f.sha256}),el('p',{text:'Last modified · '+f.modified})));
        }
        if (matches.length>60) contents.append(el('p',{text:'Showing the first 60. Refine your search or download the full list.'}));
      }
      const stop=button('Stop',()=>{generation++;prog.hidden=stop.hidden=true;say(msg,'Stopped. No files were changed.');},true);
      stop.hidden=true;
      async function run(files) {
        const token=++generation;
        preview.hidden=stop.hidden=prog.hidden=true;
        inventory=[];
        try {
          if (!files.length || files.length>500 || files.some(f=>f.size>64*MiB) ||
              files.reduce((s,f)=>s+f.size,0)>512*MiB) throw Error('Choose 1 to 500 files within the size limits.');
          if (!window.crypto?.subtle) throw Error('File hashing requires a modern browser on a secure page or localhost.');
          const records=[];
          prog.max=files.length;prog.value=0;prog.hidden=stop.hidden=false;
          for (const f of files) {
            const hash=await crypto.subtle.digest('SHA-256',await f.arrayBuffer());
            if (!ui.alive() || generation!==token) return;
            records.push({name:f.name,bytes:f.size,modified:new Date(f.lastModified).toISOString(),
              sha256:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')});
            prog.value=records.length;
            say(msg,'Checked '+records.length+' of '+files.length+'.');
          }
          inventory=records;find.value='';preview.hidden=false;display();
        } catch(error) { if (token===generation) say(msg,error.message,true); }
        finally { if (token===generation) stop.hidden=prog.hidden=true; }
      }
      const demo=button('Try example',()=>{
        pick.value='';
        run(['Evening light','Evening light','Early light'].map((v,i)=>new File([v],['notes.txt','copy.txt','morning.txt'][i],{lastModified:0})));
      },true);
      const entry=panel('Check files',pick.group,actions(button('Check for duplicates',()=>run([...pick.files])),demo,stop),prog,msg);
      ui.root.prepend(entry);
      find.addEventListener('input',display);
      pick.addEventListener('change',()=>{generation++;preview.hidden=stop.hidden=prog.hidden=true;say(msg,'');});
      ui.onRestore(()=>{generation++;inventory=[];pick.value='';contents.replaceChildren();preview.hidden=stop.hidden=prog.hidden=true;say(msg,'Choose the original files again.');});
    }
  });

  Darby.add({
    id:'photo-sorter',name:'Photo Sorter',category:'Files',icon:'camera',
    description:'Review pictures by date, name or size and choose a set to export as a list.',
    keywords:'camera gallery file sort image folder photos pictures album selection',
    mount(ui) {
      const {el,field,button,panel,actions,say,status}=ui;
      const files=field('photos','Choose pictures',{type:'file',multiple:true,accept:'image/png,image/jpeg,image/webp',
        hint:'Up to 200 PNG, JPEG or WebP files, 20 MiB each, 400 MiB total. Dates are file modifications, not camera timestamps.'});
      const sort=field('order','Order by',{type:'select',options:[['new','Newest first'],['old','Oldest first'],['name','Filename'],['size','Largest first']]});
      const search=field('match','Find pictures by name',{type:'search',maxlength:120});
      const listing=el('div',{class:'tiles'}),count=el('p',{class:'hint'}),msg=status();
      let entries=[],urls=[],start=0,ticket=0;
      const release=()=>{urls.forEach(u=>URL.revokeObjectURL(u));urls=[];};
      ui.cleanup(release);
      const save=button('Save chosen list',()=>ui.download('photo-selection.json',JSON.stringify(ordered(entries.filter(x=>x.chosen)).map(({file})=>({
        name:file.name,bytes:file.size,modified:new Date(file.lastModified).toISOString()
      })),null,2),'application/json'));
      const prev=button('Previous',()=>{start-=8;render();},true),next=button('Next',()=>{start+=8;render();},true);
      const choose=button('Select all matches',()=>{for(const e of matches())e.chosen=true;render();},true);
      const clear=button('Clear selection',()=>{for(const e of entries)e.chosen=false;render();},true);
      function matches(){
        return ordered(entries.filter(e=>e.file.name.toLowerCase().includes(search.value.trim().toLowerCase())));
      }
      function ordered(items){
        return items.sort((x,y)=>{
          const a=x.file,b=y.file;
          if (sort.value==='size')return b.size-a.size;
          if (sort.value==='name')return a.name.localeCompare(b.name,undefined,{numeric:true});
          return (sort.value==='new'?-1:1)*(a.lastModified-b.lastModified);
        });
      }
      function render() {
        listing.replaceChildren();release();
        const filtered=matches(), chosen=entries.filter(e=>e.chosen).length;
        const note=()=>{const n=entries.filter(e=>e.chosen).length;save.disabled=!n;
          count.textContent=(filtered.length?'Showing '+(start+1)+'–'+Math.min(start+8,filtered.length)+' of '+filtered.length:'No matches')+' · '+n+' chosen in total';};
        prev.disabled=start===0;next.disabled=start+8>=filtered.length;clear.disabled=!chosen;
        for(const {file} of filtered.slice(start,start+8)){
          const e=entries.find(item=>item.file===file),url=URL.createObjectURL(file);
          urls.push(url);
          const img=el('img',{src:url,alt:'Preview of '+file.name,loading:'lazy',height:130});
          img.addEventListener('error',()=>img.replaceWith(el('span',{text:'Preview unavailable'})));
          const box=el('input',{type:'checkbox',checked:e.chosen});
          box.addEventListener('change',()=>{e.chosen=box.checked;note();clear.disabled=!entries.some(x=>x.chosen);});
          listing.append(el('label',{class:'stack photo'},img,el('span',{},box,' ',file.name),
            el('small',{text:new Date(file.lastModified).toLocaleDateString()+' · '+showBytes(file.size)})));
        }
        note();
      }
      function load(items) {
        ticket++;entries=[];release();listing.replaceChildren();results.hidden=true;
        if (!items.length || items.length>200 || items.some(f=>!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>20*MiB)
            || items.reduce((n,f)=>n+f.size,0)>400*MiB) return say(msg,'Choose 1 to 200 supported pictures within the size limits.',true);
        entries=items.map(file=>({file,chosen:false}));search.value='';start=0;results.hidden=false;say(msg,'');render();
      }
      const demo=button('Try example',async()=>{
        const id=++ticket;
        const canvas=el('canvas',{width:400,height:260}),ctx=canvas.getContext('2d');
        const examples=[];
        for(const [i,color] of ['#517c93','#ce746b','#885e94'].entries()){
          ctx.fillStyle=color;ctx.fillRect(0,0,400,260);ctx.fillStyle='#ffdb83';ctx.beginPath();ctx.arc(120+i*80,80+i*20,32,0,2*Math.PI);ctx.fill();
          ctx.fillStyle='#172840';ctx.beginPath();ctx.moveTo(0,245);ctx.lineTo(140,118);ctx.lineTo(240,196);ctx.lineTo(320,154);ctx.lineTo(400,210);ctx.lineTo(400,260);ctx.lineTo(0,260);ctx.fill();
          examples.push(new File([await new Promise(resolve=>canvas.toBlob(resolve))],['Dawn','Noon','Dusk'][i]+'.png',{type:'image/png',lastModified:Date.UTC(2025,2,5+i,12)}));
        }
        if(id===ticket && ui.alive()){files.value='';load(examples);}
      },true);
      panel('Your pictures',files.group,actions(demo),msg);
      const results=panel('Review pictures',el('div',{class:'tiles'},sort.group,search.group),actions(choose,clear),count,listing,actions(prev,next,save),
        el('p',{class:'hint',text:'The JSON list contains filenames, sizes and modification dates. The original pictures stay in place. Projects retain the sort and filter only.'}));
      results.hidden=true;
      files.addEventListener('change',()=>load([...files.files]));
      for (const node of [sort,search])node.addEventListener('input',()=>{start=0;render();});
      ui.onRestore(()=>{ticket++;entries=[];release();listing.replaceChildren();results.hidden=true;files.value='';say(msg,'Choose the original pictures again.');});
    }
  });
})();
