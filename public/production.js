// Darby Tools. Local preparation only. The user decides where each file goes.
(() => {
  'use strict';
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const join = (...parts) => parts.filter(Boolean).join('\n\n');
  const pad = n => String(n).padStart(2,'0');
  const day = value => {
    const d = new Date(value + 'T00:00:00.000Z');
    check(/^\d{4}-\d\d-\d\d$/.test(value) && !value.startsWith('0000') &&
      Number.isFinite(+d) && d.toISOString().slice(0,10)===value,'Choose a valid date.');
    return value;
  };

  function rows(text, count, label, max) {
    const list = text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    check(list.length && list.length<=max,'Enter 1 to ' + max + ' ' + label + ' rows.');
    return list.map((s,i)=>{
      const fields = s.split('|').map(x=>x.trim());
      check(fields.length===count && fields.every(Boolean),
        'Check ' + label + ' row ' + (i+1) + '. Enter ' + count + ' parts separated by |.');
      return fields;
    });
  }
  // Rebuild structured downloads from the current inputs, independently of the editable copy.
  function worksheet(ui, fields, build, options) {
    const msg = ui.status();
    const run = action => () => {
      ui.say(msg,'');
      const data = {};
      for (const f of fields) {
        if (!f.reportValidity()) return;
        data[f.id] = f.value.trim();
        if (f.required && !data[f.id]) {
          f.focus();
          return ui.say(msg,'Fill in the required fields.',true);
        }
      }
      try { action(build(data)); }
      catch (err) { ui.say(msg,err.message,true); }
    };
    const preview = ui.button(options.action,run(data=>ui.output(options.title,options.text(data),options.file+'.txt')));
    const json = ui.button('Save ' + options.label + ' JSON',run(data=>{
      ui.download(options.file+'.json',JSON.stringify(data,null,2)+'\n','application/json');
      ui.say(msg,'Prepared JSON from the current fields.');
    }),true);
    const actions = [preview,json];
    if (options.calendar) {
      actions.push(ui.button('Save calendar (.ics)',run(data=>{
        ui.download(options.file+'.ics',options.calendar(data),'text/calendar;charset=utf-8');
        ui.say(msg,'Calendar file prepared. Open it in your calendar app to review the event.');
      }),true));
    }
    return [ui.el('p',{class:'hint',text:'File exports here use the fields above. Edits to the draft below go into Save text.'}),
      ui.actions(...actions),msg];
  }

  // Floating wall times are ambiguous on a clock change. Use the offset at show time.
  const offsetText = m => 'UTC' + (m<0?'-':'+') + pad(Math.floor(Math.abs(m)/60)) + ':' + pad(Math.abs(m)%60);
  const utcStamp = iso => iso.slice(0,19).replace(/[-:]/g,'')+'Z';
  const escapeEvent = text => text.replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/[;,]/g,c=>'\\'+c);
  function fold(text) {
    const encoder = new TextEncoder();
    let out='', length=0;
    for (const ch of text) {
      const bytes=encoder.encode(ch).length;
      if (length+bytes>75) { out+='\r\n '; length=1; }
      out+=ch;
      length+=bytes;
    }
    return out;
  }
  function calendar(data) {
    const body = ['Manual broadcast. Start the stream yourself.',
      'Setup begins at ' + data.setupUtc,
      ...data.cues.map(cue=>'+'+cue.minute+' min  '+cue.title)].join('\n');
    const lines = [
      'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Darby Tools//Stream Plan 1.0//EN',
      'BEGIN:VEVENT','UID:'+data.eventId,'DTSTAMP:'+utcStamp(new Date().toISOString()),
      'DTSTART:'+utcStamp(data.startUtc),'DTEND:'+utcStamp(data.endUtc),
      'SUMMARY:'+escapeEvent(data.title),'DESCRIPTION:'+escapeEvent(body),
      'STATUS:TENTATIVE','CLASS:PRIVATE'
    ];
    if (data.setupMinutes) lines.push(
      'BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-PT'+data.setupMinutes+'M',
      'DESCRIPTION:Prepare for '+escapeEvent(data.title),'END:VALARM');
    lines.push('END:VEVENT','END:VCALENDAR');
    return lines.map(fold).join('\r\n')+'\r\n';
  }

  Darby.add({
    id:'stream-on-a-schedule',name:'Stream on a Schedule',category:'Planning', icon:'calendar',
    description:'Prepare a run sheet, a calendar reminder and a JSON plan. You start the broadcast yourself.',
    keywords:'livestream live video broadcast show production run of show reminder ics event',
    mount(ui) {
      const {field,el,panel,example,actions} = ui;
      const title = field('streamTitle','Show title',{required:true,maxlength:180});
      const date = field('streamDate','Show date',{type:'date',min:'1900-01-01',max:'9998-12-31',required:true});
      const time = field('streamTime','Start time',{type:'time',required:true});
      const offset = field('streamOffset','UTC offset on the show date',{
        type:'select',required:true,options:[['','Choose the offset'],...Array.from({length:105},(_,i)=>{
          const m = i*15-720;
          return [String(m),offsetText(m)];
        })],hint:'Use the offset for the date and location of the show, including any daylight saving change.'});
      const duration = field('streamMinutes','Show length in minutes',{type:'number',min:1,max:720,step:1,value:30,required:true});
      const setup = field('streamSetup','Setup minutes before the show',{type:'number',min:0,max:240,step:1,value:15,required:true});
      const cues = field('streamCues','Optional running order',{type:'textarea',rows:5,maxlength:6000,
        hint:'Enter one start minute | segment per line, up to 80. Begin at minute 0 and use increasing whole minutes.'});
      const fields = [title,date,time,offset,duration,setup,cues];
      const sample = {streamTitle:'The Sunday reading room',streamDate:'2027-01-17',streamTime:'19:30',
        streamOffset:'-300',streamMinutes:30,streamSetup:15,streamCues:'0 | Welcome\n3 | Reading\n20 | Questions\n28 | Closing'};
      // Repeated exports of one plan from this tab share a calendar identity.
      let previous='', eventId='';
      function build(v) {
        day(v.streamDate);
        check(/^([01]\d|2[0-3]):[0-5]\d$/.test(v.streamTime),'Choose a time in hours and minutes.');
        const startMinutes=Number(v.streamOffset), length=Number(v.streamMinutes), lead=Number(v.streamSetup);
        check(Number.isInteger(startMinutes/15) && startMinutes>=-720 && startMinutes<=840,'Check the UTC offset.');
        check(Number.isInteger(length) && length>=1 && length<=720 && Number.isInteger(lead) && lead>=0 && lead<=240,'Use whole minutes within the two ranges.');
        const t=Date.parse(v.streamDate+'T'+v.streamTime+':00Z')-startMinutes*60000;
        const iso = min=>new Date(t+min*60000).toISOString().replace('.000Z','Z');
        const parts = v.streamCues ? rows(v.streamCues,2,'segment',80) : [['0','Start the show']];
        let last=-1;
        const cues = parts.map(([token,label],i)=>{
          const minute=Number(token);
          check(/^\d+$/.test(token) && minute<length && minute>last && (i!==0 || minute===0),
            'Check segment ' + (i+1) + '. Start at 0, increase each minute and stay within the show length.');
          last=minute;
          return {minute,startUtc:iso(minute),title:label};
        });
        check(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v.streamTitle+v.streamCues),'Remove control characters from the title or segments.');
        const identity = JSON.stringify([v.streamTitle,t]);
        if (identity!==previous) {
          const bits = crypto.getRandomValues(new Uint32Array(4));
          eventId=Array.from(bits,n=>n.toString(16).padStart(8,'0')).join('')+'@darbytools.local';
          previous=identity;
        }
        return {format:'darby-stream-plan/1',eventId,title:v.streamTitle,manualStartRequired:true,
          offsetMinutes:startMinutes,setupMinutes:lead,durationMinutes:length,setupUtc:iso(-lead),startUtc:iso(0),endUtc:iso(length),cues};
      }
      function text(d) {
        const at = iso=>new Date(Date.parse(iso)+d.offsetMinutes*60000).toISOString().slice(0,16).replace('T',' ');
        return join(d.title,'All times use '+offsetText(d.offsetMinutes),
          'Setup  '+at(d.setupUtc)+'\nStart  '+at(d.startUtc)+'\nFinish  '+at(d.endUtc),
          d.cues.map(c=>at(c.startUtc)+'  '+c.title).join('\n'),
          '[ ] Check sound and picture.\n[ ] Start the broadcast manually.\n[ ] Confirm the stream ended.');
      }
      panel('Plan a single broadcast',actions(example(sample),el('span',{class:'hint',text:'* Required'})),
        el('p',{class:'hint',text:'The calendar file contains one tentative event with a setup reminder if requested. Import it once. No streaming account is connected.'}),
        title.group,el('div',{class:'tiles'},date.group,time.group),offset.group,
        el('div',{class:'tiles'},duration.group,setup.group),cues.group,
        ...worksheet(ui,fields,build,{action:'Build run sheet',title:'Your run sheet',label:'plan',file:'stream-plan',calendar,text}));
    }
  });

  // Hundredths of one percent keep split arithmetic exact.
  const percent = n => Math.floor(n/100)+'.'+pad(n%100)+'%';
  function parseShares(text) {
    const seen = new Set();
    const people = rows(text,3,'contributor',40).map(([name,role,token],i)=>{
      const k = name.normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
      check(!seen.has(k),'Use distinct contributor names. Combine roles for a repeated name.');
      seen.add(k);
      const m=/^(\d{1,3})(?:\.(\d{1,2}))?%?$/.exec(token);
      const points=m ? Number(m[1])*100+Number((m[2]||'').padEnd(2,'0')) : 0;
      check(points>0 && points<=10000,'Check row ' + (i+1) + '. Enter a percentage above 0 and up to 100, with at most two decimals.');
      return {name,role,shareBasisPoints:points};
    });
    return {people,total:people.reduce((s,p)=>s+p.shareBasisPoints,0)};
  }
  Darby.add({
    id:'song-paperwork',name:'Song Paperwork',category:'Music',icon:'note',
    description:'Check that song splits add to 100% and make a worksheet with your registration checklist.',
    keywords:'music collaboration songwriters credits splits contributor registration checklist',
    mount(ui) {
      const {field,el,panel,example,actions,say,status} = ui;
      const title=field('songTitle','Song title',{required:true,maxlength:180});
      const version=field('songVersion','Version or session label',{required:true,maxlength:100,placeholder:'Studio demo 2'});
      const shares=field('songShares','Contributors and proposed shares',{type:'textarea',rows:5,maxlength:6000,required:true,
        hint:'Enter one name | role | percentage per line, up to 40. Use one set of shares totaling 100%.'});
      const destinations=field('songDestinations','Your registration destinations',{type:'textarea',rows:3,maxlength:2400,
        hint:'Optional. Enter one place or contact per line to include on the checklist.'});
      const tally=status();
      function totalMessage(n) {
        return 'Total '+percent(n)+(n===10000?' · Balanced':n<10000?' · '+percent(10000-n)+' remaining':' · '+percent(n-10000)+' over');
      }
      function update() {
        if (!shares.value.trim()) return say(tally,'');
        try {
          const {total}=parseShares(shares.value);
          say(tally,totalMessage(total),total!==10000);
        } catch (err) { say(tally,err.message,true); }
      }
      shares.addEventListener('input',update);
      const sample={songTitle:'Window on the Harbor',songVersion:'Acoustic demo 2',
        songShares:'Jo R. | Words | 33.33\nRae N. | Melody | 33.33\nAvery P. | Words and melody | 33.34',
        songDestinations:'Studio catalog\nContributor records'};
      function build(v) {
        const {people,total}=parseShares(v.songShares);
        check(total===10000,totalMessage(total)+'. Adjust the shares before exporting.');
        const items=v.songDestinations.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
        check(items.length<=40,'Use up to 40 checklist destinations.');
        return {format:'darby-song-worksheet/1',title:v.songTitle,version:v.songVersion,
          contributors:people,totalBasisPoints:total,registrationDestinations:items};
      }
      function text(d) {
        return join('Draft split sheet\n'+d.title+'\n'+d.version,
          d.contributors.map(p=>p.name+'  /  '+p.role+'  /  '+percent(p.shareBasisPoints)).join('\n'),
          'Total  '+percent(d.totalBasisPoints),
          'Registration checklist\n[ ] Confirm the title and version.\n[ ] Review names, roles and shares together.\n[ ] Keep a copy of the reviewed sheet.',
          d.registrationDestinations.length ? d.registrationDestinations.map(s=>'[ ] '+s+'    Reference __________').join('\n') :
            '[ ] Add your destinations and reference numbers.');
      }
      panel('One version of a song', actions(example(sample),el('span',{class:'hint',text:'* Required'})),
        el('p',{class:'hint',text:'This is a planning worksheet. Nothing is signed, registered or sent.'}),
        title.group,version.group,shares.group,tally,destinations.group,
        ...worksheet(ui,[title,version,shares,destinations],build,
          {action:'Make split sheet',title:'Draft for review',file:'song-split-sheet',label:'worksheet',text}));
    }
  });

  Darby.form({
    id:'speak-a-letter',name:'Speak a Letter',category:'Writing',icon:'pen',
    description:'Type or use your keyboard’s dictation. Edit a letter and print it in regular or large type.',
    keywords:'letter correspondence personal note large print accessible dictation',
    title:'Write a letter',
    fields:[
      ['letterDate','Optional date',{type:'date'}],
      ['letterGreeting','Greeting',{required:true,maxlength:160,placeholder:'Dear Morgan,'}],
      ['letterBody','What would you like to say?',{type:'textarea',required:true,rows:7,maxlength:40000,
        hint:'Type here, or use dictation on your device keyboard if available. The tool does not record or transcribe audio. Keyboard dictation follows your device’s privacy settings.'}],
      ['letterClosing','Closing',{required:true,maxlength:140,value:'Warmly,'}],
      ['letterSignature','Signature',{required:true,maxlength:160}],
      ['letter-size','Draft and print size',{type:'select',options:[['large','Large (18 pt)'],['standard','Regular (12 pt)']]}]
    ],
    sample:{letterDate:'2027-02-08',letterGreeting:'Dear Morgan,',letterBody:'Thank you for lending me the old neighborhood photographs.\n\nThe view from the corner shop brought back so many memories. I would love to hear the story behind it.',letterClosing:'With thanks,',letterSignature:'Rae','letter-size':'large'},
    go:'Make my letter',result:'Edit your letter before printing',
    build(v) {
      const date=v.letterDate && new Intl.DateTimeFormat('en-US',{dateStyle:'long',timeZone:'UTC'}).format(new Date(day(v.letterDate)));
      return join(date,v.letterGreeting,v.letterBody.replace(/\n(?:[ \t]*\n)+/g,'\n\n'),v.letterClosing+'\n'+v.letterSignature);
    }
  });
})();
