/* Solar clocks and distance experiments. No network or device location lookup. */
(() => {
  'use strict';
  const day = 86400000, tau = Math.PI * 2, degree = tau / 360;
  const mod = (x, n) => ((x % n) + n) % n;
  const pad = n => String(n).padStart(2,'0');
  const iso = t => new Date(t).toISOString().slice(0,19);
  const sin = a => Math.sin(a * degree), cos = a => Math.cos(a * degree);
  const atan = (y,x) => Math.atan2(y,x) / degree;
  const clamp = x => Math.max(-1,Math.min(1,x));
  const note = (ui,text) => ui.el('p',{class:'hint',text});
  const details = (ui,...lines) => ui.el('details',{},ui.el('summary',{text:'Method and sources'}),
    lines.map(text=>note(ui,text)));
  const grid = (ui,...items) => ui.el('div',{class:'tiles'},items);
  const card = (ui,title,value,subtitle) => ui.el('div',{},
    ui.el('h3',{text:title}),ui.el('p',{class:'metric',text:value}),note(ui,subtitle));
  const num = (ui,id,label,value,min,max) => ui.field(id,label,{value,min,max,type:'number',step:'any',required:true});
  function timeString(fraction) {
    const seconds = mod(Math.round(fraction * 86400),86400);
    return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(pad).join(':');
  }
  function reportText(header,rows,footnote) {
    return [header,'',...rows.map(r => r.join(' · ')),'',footnote].join('\n');
  }

  // Paul Schlyter's low-precision orbital elements. Solve Kepler's equation
  // in radians, then return true anomaly in degrees and distance in semimajor axes.
  function orbit(mean,e) {
    const m = mod(mean,360)*degree;
    let a = m;
    for (let j=0; j<5; j++) a -= (a - e*Math.sin(a) - m) / (1 - e*Math.cos(a));
    const x = Math.cos(a)-e, y = Math.sin(a)*Math.sqrt(1-e*e);
    return {trueAnomaly:atan(y,x),distance:Math.hypot(x,y)};
  }
  function lunarPosition(ms) {
    const d = (ms-Date.UTC(1999,11,31))/day;
    const sunMean = 356.047 + .9856002585*d;
    const perihelion = 282.9404 + .0000470935*d;
    const sun = perihelion + orbit(sunMean,.016709-1.151e-9*d).trueAnomaly;
    const m = 115.3654 + 13.0649929509*d;
    const node = 125.1228 - .0529538083*d;
    const peri = 318.0634 + .1643573223*d;
    const body = orbit(m,.0549);
    const u = body.trueAnomaly + peri;
    const f = m + peri;
    const D = node + f - sunMean - perihelion;
    const lon = node + atan(sin(u)*cos(5.1454),cos(u))
      + .658*sin(2*D) - 1.274*sin(m-2*D) - .186*sin(sunMean)
      - .059*sin(2*m-2*D) - .057*sin(m-2*D+sunMean) + .053*sin(m+2*D)
      + .046*sin(2*D-sunMean) + .041*sin(m-sunMean) - .035*sin(D)
      - .031*sin(m+sunMean) - .015*sin(2*f-2*D) + .011*sin(m-4*D);
    const lat = Math.asin(sin(u)*sin(5.1454))/degree - .173*sin(f-2*D)
      - .055*sin(m-f-2*D) - .046*sin(m+f-2*D) + .033*sin(f+2*D) + .017*sin(2*m+f);
    const radius = body.distance*60.2666 - .58*cos(m-2*D) - .46*cos(2*D);
    const e = 23.4393 - 3.563e-7*d;
    const x=cos(lon)*cos(lat), y=sin(lon)*cos(lat), z=sin(lat);
    return {
      ra:atan(y*cos(e)-z*sin(e),x), dec:Math.asin(clamp(y*sin(e)+z*cos(e)))/degree,
      radius, phase:mod(lon-sun,360), meanPhase:mod(D,360),
      lit:(1-cos(lon-sun)*cos(lat))/2
    };
  }
  function horizon(start,lat,lon) {
    const height = minute => {
      const t = start + minute*60000;
      const m = lunarPosition(t);
      const days = (t - Date.UTC(2000,0,1,12))/day;
      const angle = 15*(18.697375 + 24.065709824279*days) + lon - m.ra;
      const elevation = Math.asin(clamp(sin(lat)*sin(m.dec)+cos(lat)*cos(m.dec)*cos(angle)))/degree;
      const parallax = Math.asin(1/m.radius)/degree;
      const limb = Math.asin(1737.4/(6378.137*m.radius))/degree;
      return elevation + .5666 + limb - parallax;
    };
    let previous=height(0);
    const rise=[], set=[];
    const above = previous>=0;
    for (let minute=3; minute<=1440; minute+=3) {
      const y=height(minute);
      if ((y>=0)!==(previous>=0)) {
        let a=minute-3,b=minute;
        for(let k=0;k<10;k++) {
          const mid=(a+b)/2;
          if ((height(mid)>=0)===(y>=0)) b=mid;
          else a=mid;
        }
        const rounded=Math.round((a+b)/2);
        (y>=0?rise:set).push(pad(Math.floor(rounded/60))+':'+pad(rounded%60));
      }
      previous=y;
    }
    return {rise,set,above};
  }
  function moonImage(ui,angle,phase) {
    const canvas = ui.el('canvas',{width:860,height:230,role:'img','aria-label':phase+' schematic'});
    const c = canvas.getContext('2d');
    c.fillStyle='#0b0e1c'; c.fillRect(0,0,860,230);
    for (let i=0;i<108;i++) {
      c.fillStyle=i%3===0?'#9fa0ad':'#5b6081';
      c.fillRect((17+i*263)%860,(7+i*i*31)%230,2,2);
    }
    c.fillStyle='#313952'; c.beginPath(); c.arc(430,115,94,0,tau); c.fill();
    c.fillStyle='#f7f3ea';
    for (let i=-94;i<94;i++) {
      const half=Math.sqrt(94*94-(i+.5)**2);
      const start=angle<180?half*cos(angle):-half;
      c.fillRect(430+start,115+i,half*(1-cos(angle)),1);
    }
    return canvas;
  }

  // TT − UTC from USNO TAI − UTC effective dates, plus 32.184 s.
  const leapDates = ['2006-01-01','2009-01-01','2012-07-01','2015-07-01','2017-01-01'].map(x=>Date.parse(x));
  function marsDay(t) {
    const tt = 64.184 + leapDates.filter(date => date<=t).length;
    return ((t-Date.UTC(2000,0,6))/day + tt/86400)/1.0274912517 + 44796 - .0009626;
  }
  function clocks(ui,lunar) {
    const {field,panel,button,actions,status,say,el} = ui;
    const now = iso(Date.now());
    const date = field('earth-date','Date in UTC',{type:'date',min:'2000-01-01',max:'2099-12-31',value:now.slice(0,10),required:true});
    const time = field('earth-time','Time in UTC',{type:'time',step:1,value:now.slice(11),required:true});
    const lat = num(ui,'latitude','Latitude in degrees',51.5074,-90,90);
    const lon = num(ui,'longitude','Longitude in degrees',lunar?-.1278:0,-180,180);
    const notice = status();
    const body = el('div',{class:'stack'});
    const sample = lunar ? {'earth-date':'2026-12-02','earth-time':'06:45:00',latitude:51.5074,longitude:-.1278}
                         : {'earth-date':'2000-01-06','earth-time':'00:00:00',longitude:0};
    let tick = null, cacheKey, crossings, report = null;
    const save = button('Save report',()=>ui.download(lunar?'moon-clock.txt':'mars-clock.txt',report),true);
    function stop() {
      clearInterval(tick);
      tick = null;
      live.textContent='Follow current time';
    }
    function update() {
      body.replaceChildren();
      report=null; save.disabled=true;
      const ms = Date.parse(date.value+'T'+time.value+'Z');
      if (![date,time,lon,...(lunar?[lat]:[])].every(c=>c.validity.valid) || !Number.isFinite(ms)) {
        stop();
        say(notice,'Choose a UTC date in 2000–2099, a time and valid coordinates.',true);
        return;
      }
      say(notice,'');
      save.disabled=false;
      const east = Number(lon.value);
      const header = (lunar?'Moon Clock':'Mars Clock') + ' · '+iso(ms).replace('T',' ')+' UTC';
      if (lunar) {
        const north = Number(lat.value);
        const key = [date.value,north,east].join();
        if (key!==cacheKey) {
          crossings=horizon(Date.parse(date.value),north,east);
          cacheKey=key;
        }
        const m = lunarPosition(ms);
        const quarter = Math.round(m.phase/90);
        const phase = Math.abs(m.phase-quarter*90) <= 3 ?
          ['New moon','First quarter','Full moon','Last quarter'][quarter%4] :
          ['Waxing crescent','Waxing gibbous','Waning gibbous','Waning crescent'][Math.floor(m.phase/90)];
        const site = Math.floor(mod(m.meanPhase+23.47,360)/15);
        const rows = [
          [phase,(100*m.lit).toFixed(1)+'% lit','Approximate phase, north up'],
          ['Moonrise',crossings.rise.join(', ') || 'No rise','UTC on this date'],
          ['Moonset',crossings.set.join(', ') || 'No set','UTC on this date'],
          ['Tranquility Base',pad(site)+':00 to '+pad((site+1)%24)+':00','Estimated local mean solar hour on the Moon']
        ];
        const target = north+'° latitude, '+east+'° longitude';
        const noteText = 'A solar day on the Moon spans about 29.5 Earth days. Each hour on the lunar dial lasts more than an Earth day.';
        body.append(moonImage(ui,m.phase,phase),grid(ui,...rows.map(row=>card(ui,...row))));
        const visibility = !crossings.rise.length && !crossings.set.length ?
          'The Moon stays '+(crossings.above?'above':'below')+' the modeled horizon for this UTC day.' : '';
        if (visibility) body.append(note(ui,visibility));
        body.append(note(ui,noteText));
        report=reportText(header+'\n'+target,rows,visibility+'\nFlat horizon estimate. The Moon dial ignores libration.');
      } else {
        const sol=marsDay(ms);
        const rows = [
          ['Prime meridian',timeString(sol),'Coordinated Mars Time'],
          ['Gale crater',timeString(sol+137.4416/360),'Curiosity landing site · 137.4416° E'],
          ['Jezero crater',timeString(sol+77.45/360),'Perseverance landing site · 77.45° E'],
          ['Chosen longitude',timeString(sol+east/360),Math.abs(east)+'° '+(east<0?'W':'E')+' on Mars']
        ];
        const stamp = 'Mars Sol Date '+sol.toFixed(5);
        body.append(el('p',{class:'metric',text:stamp}),grid(ui,...rows.map(r=>card(ui,...r))),
          note(ui,'A sol lasts about 24 hours and 39 Earth minutes. Each Mars clock divides it into 24 equal hours. Landing-site clocks stay fixed as rovers travel.'));
        report=reportText(header+'\n'+stamp,rows,'Local mean solar times. The calculation holds leap seconds fixed after 2017.');
      }
    }
    function current() {
      const value = iso(Date.now());
      date.value=value.slice(0,10);
      time.value=value.slice(11);
      update();
    }
    const live=button('Follow current time',()=>{
      if (tick!==null) return stop();
      tick=setInterval(current,1000);
      live.textContent='Freeze time';
      current();
    });
    const sampleBtn=ui.example(sample);
    panel('Choose a moment',hintForClock(),grid(ui,date.group,time.group),grid(ui,...(lunar?[lat.group]:[]),lon.group),
      actions(live,sampleBtn), notice);
    function hintForClock() {
      return note(ui,lunar?'Enter your own coordinates or use the London example. West and south are negative. Rise and set use the entire UTC date.':'Enter an east-positive longitude on Mars. West is negative. The example is a benchmark near Mars midnight.');
    }
    const guide=lunar ? details(ui,
      'Orbital elements and leading perturbations follow Paul Schlyter, Computing planetary positions. Major phase labels apply within three degrees of alignment or quadrature. Illumination ignores eclipses.',
      'Rise and set use the U.S. Naval Observatory sidereal time and upper-limb conventions. The model checks every three minutes at sea level and refines each crossing. Weather, terrain and grazing events can shift or hide a crossing, especially near the poles.',
      'The Apollo 11 landing site is near 23.47° east in the LROC coordinates. We use mean lunar elongation and longitude for its approximate solar hour, ignoring libration.'):
      details(ui,'Mean solar times follow Allison & McEwen and the Mars24 algorithm, using Mars Sol Date as a continuous day count. Local mean time adds one hour per 15° east.',
        'Landing longitudes come from the Mars24 FAQ. Mission clocks can differ. UTC to terrestrial time uses the U.S. Naval Observatory leap-second table through 2017. Future changes are omitted.');
    panel(lunar?'Moon and horizon':'Clocks across Mars',body,save,guide);
    for (const input of [date,time,lat,lon]) {
      input.addEventListener('input',()=>{stop();update();});
      input.addEventListener('change',()=>{stop();update();});
    }
    ui.onRestore(()=>{stop();update();});
    ui.cleanup(stop);
    update();
  }

  Darby.add({id:'moon-clock',name:'Moon Clock',category:'Science',icon:'moon',
    description:'See the Moon’s phase, estimated rise and set times, and solar hour at Tranquility Base.',
    keywords:'lunar moonrise moonset illumination phase astronomy sky', mount:ui=>clocks(ui,true)});
  Darby.add({id:'mars-clock',name:'Mars Clock',category:'Science',icon:'globe',
    description:'Compare Earth time with Mars time at two rover landing sites and a longitude you choose.',
    keywords:'Mars sol date mean solar time Gale Jezero Curiosity Perseverance', mount:ui=>clocks(ui,false)});

  Darby.add({
    id:'walk-on-the-moon', name:'Walk on the Moon', category:'Science', icon:'moon',
    description:'See how much of Earth, the Moon and Mars you would cover with the same walk.',
    keywords:'steps kilometers kilometres miles walking lunar route distance planet exercise',
    mount(ui) {
      const bodies = [['Earth',6371.0084],['Moon',1737.4],['Mars',3389.5]];
      const amount = num(ui,'distance','Distance walked',5,.001,1000000);
      const unit = ui.field('units','Units',{type:'select',options:[['km','Kilometers'],['mi','Miles'],['m','Meters']]});
      const days = ui.field('walk-days','Repeat for this many days',{type:'number',value:1,min:1,max:3650,step:1,required:true});
      const message=ui.status(), result=ui.el('div',{class:'stack'});
      ui.panel('Plot a walk',ui.example({distance:3.5,units:'mi','walk-days':30}),grid(ui,amount.group,unit.group,days.group),message);
      ui.panel('Around each world',result,details(ui,
        'The model lays your distance eastward along the equator of a smooth sphere. It keeps the distance fixed across worlds. It ignores terrain, gravity, and the practical limits of a walk.',
        'JPL Solar System Dynamics, planetary and satellite physical parameters, supplies the mean radii. One international mile equals 1.609344 km by the NIST conversion table.'));
      function update() {
        result.replaceChildren();
        const km = Number(amount.value)*Number(days.value)*({km:1,mi:1.609344,m:.001})[unit.value];
        if (![amount,days].every(x=>x.validity.valid) || !Number.isFinite(km) || km>1000000) {
          ui.say(message,'Enter a positive distance, a whole day count from 1 to 3,650 and up to 1,000,000 km total.',true);
          return;
        }
        ui.say(message,'');
        const distance = km.toLocaleString('en-US',{maximumFractionDigits:6})+' km';
        const rows = bodies.map(([name,r])=>{
          const laps = km/(tau*r);
          const percent=Number((laps*100).toPrecision(5));
          const arc=Number((laps*360).toPrecision(6));
          return [name,percent+'%',arc+'° along the equator',r+' km radius'];
        });
        result.append(ui.el('p',{class:'metric',text:distance+' over '+days.value+(days.value==='1'?' day':' days')}),
          grid(ui,rows.map(row=>card(ui,row[0],row[1],row[2]))),
          note(ui,'Each percentage is your share of a full circle. The path covers more degrees on a smaller world.'));
        const max=Number(rows[1][1].slice(0,-1));
        for (const [label,r] of bodies) {
          const ratio=km/(tau*r)*100;
          result.append(ui.el('label',{},label,ui.el('progress',{value:Math.min(ratio,max),max,'aria-label':label+' relative distance'})));
        }
        result.append(note(ui,'The longest bar represents the Moon’s share. All three bars use the same relative scale.'),
          ui.button('Save report',()=>ui.download('walk-comparison.txt',reportText('Walk comparison · '+amount.value+' '+unit.value+' per day × '+days.value+' = '+distance,
          rows,'Equal distance along each idealized equator. The percentage is distance divided by circumference.')),true));
      }
      for (const input of [amount,unit,days]) input.addEventListener('input',update);
      ui.onRestore(update);
      update();
    }
  });

  Darby.add({
    id:'message-delay',name:'Message Delay',category:'Science',icon:'message',
    description:'Time a simulated message to the Moon or Mars. Watch it arrive here after a light-speed delay.',
    keywords:'space speed of light distance communication radio latency voice recording',
    mount(ui) {
      const {el,button,field,panel,actions,status,say} = ui;
      const distances = {moon:384400,near:54600000,far:401000000};
      const target=field('destination','Destination',{type:'select',options:[
        ['moon','Moon · mean distance'],['near','Mars · near example'],['far','Mars · far example'],['custom','Custom distance']]});
      const distance=num(ui,'separation','Distance in kilometers',384400,1,1000000000);
      const trip=field('trip','Path',{type:'select',options:[['1','One way'],['2','There and back']]});
      const speed=field('speed','Playback speed',{type:'select',options:[['1','Real time'],['60','60× faster'],['600','600× faster']]});
      const message=field('signal-text','Text to reveal on arrival',{type:'textarea',rows:2,maxlength:300,placeholder:'Hello from Earth'});
      const received=el('p',{}), line=el('p',{class:'metric'}), progress=el('progress',{max:1,value:0,'aria-label':'Message journey'});
      const sound=el('audio',{controls:true,hidden:true,'aria-label':'Received recording'});
      const audioStatus=status(), timerStatus=status();
      let audioURL,stream,recorder,recordTimer,revision=0,waiting=false;
      let tick,route;
      function cancel() {
        clearInterval(tick); tick=null;
        progress.value=0; received.textContent='';
        sound.pause(); sound.hidden=true;
        say(timerStatus,'');
        cancelButton.disabled=true;
      }
      function update() {
        cancel();
        const chosen=target.value;
        distance.disabled=chosen!=='custom';
        if (distance.disabled) distance.value=distances[chosen];
        const km=Number(distance.value), factor=Number(speed.value);
        if (!Number.isFinite(km) || km<1 || km>1000000000) {
          route=null; line.textContent='Use 1 to 1,000,000,000 km.';
          report.disabled=true;
          return;
        }
        const seconds=km*Number(trip.value)/299792.458;
        const summary=km.toLocaleString('en-US',{maximumFractionDigits:6})+' km each way · '+trip.selectedOptions[0].textContent;
        route={summary,seconds,factor};
        line.textContent='Travel time '+seconds.toFixed(6)+' s · Timer '+(seconds/factor<.001?'< 0.001':(seconds/factor).toFixed(3))+' s';
        report.disabled=false;
      }
      function release() {
        clearTimeout(recordTimer);
        if (recorder && recorder.state!=='inactive') recorder.stop();
        if (stream) stream.getTracks().forEach(track=>track.stop());
        stream=null;
      }
      function forget() {
        revision++;
        release();
        waiting=false;
        sound.pause(); sound.removeAttribute('src'); sound.load();
        if (audioURL) URL.revokeObjectURL(audioURL);
        audioURL=null;
        record.disabled=false; stop.disabled=true; clear.disabled=true;
        say(audioStatus,'');
        cancel();
      }
      const record=button('Record up to 10 seconds',async ()=>{
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
          say(audioStatus,'Recording needs microphone support and permission. You can still use text.',true);
          return;
        }
        forget();
        const request=++revision;
        waiting=true; record.disabled=true; stop.disabled=false;
        say(audioStatus,'Waiting for microphone access…');
        try {
          const device=await navigator.mediaDevices.getUserMedia({audio:true});
          if (request!==revision || !ui.alive() || document.hidden) {
            device.getTracks().forEach(track=>track.stop());
            return;
          }
          stream=device;
          const audio=new MediaRecorder(device), parts=[];
          recorder=audio;
          audio.ondataavailable=e=>{ if(e.data.size) parts.push(e.data); };
          audio.onerror=()=>{ if (request===revision) { forget(); say(audioStatus,'Recording stopped. Try using text.',true); } };
          audio.onstop=()=>{
            if (request!==revision || !ui.alive()) return;
            release();
            waiting=false; record.disabled=false; stop.disabled=true;
            const clip=new Blob(parts,{type:audio.mimeType});
            if (!clip.size) return say(audioStatus,'No audio captured. Try again.',true);
            audioURL=URL.createObjectURL(clip);
            sound.src=audioURL; clear.disabled=false;
            say(audioStatus,'Voice clip ready. It stays in this tab.');
          };
          audio.start();
          say(audioStatus,'Recording locally for up to 10 seconds.');
          recordTimer=setTimeout(release,10000);
        } catch (_) {
          if (request!==revision) return;
          forget();
          say(audioStatus,'Microphone unavailable. Use a text message or try again.',true);
        }
      },true);
      const stop=button('Stop recording',()=>{ if (stream) release(); else forget(); },true);
      const clear=button('Remove recording',forget,true);
      clear.disabled=stop.disabled=true;
      const cancelButton=button('Cancel',cancel,true);
      const report=button('Save timing',()=>{
        if (route) ui.download('message-delay.txt',['Local simulation',route.summary,
          'Travel time '+route.seconds.toFixed(6)+' s','Playback speed ×'+route.factor,
          'Speed of light in vacuum · 299792.458 km/s'].join('\n'));
      },true);
      const start=button('Start simulation',()=>{
        update();
        if (!route) return;
        if (waiting) return say(timerStatus,'Finish the recording first.',true);
        const text=message.value.trim();
        if (!text && !audioURL) return say(timerStatus,'Write a message or make a recording first.',true);
        const startTime=performance.now(), delay=1000*route.seconds/route.factor;
        cancelButton.disabled=false;
        say(timerStatus,'Simulating travel. Nothing is transmitted.');
        const frame=()=>{
          const fraction=Math.min(1,(performance.now()-startTime)/delay);
          progress.value=fraction;
          if (fraction<1) return;
          clearInterval(tick); tick=null; cancelButton.disabled=true;
          received.textContent=text;
          say(timerStatus,'Arrived on this device.');
          if (audioURL) {
            sound.hidden=false;
            sound.currentTime=0;
            sound.play().catch(()=>{
              if (ui.alive() && !sound.hidden) say(timerStatus,'Arrived. Use the audio control to listen.');
            });
          }
        };
        tick=setInterval(frame,40);
      });
      panel('Set a distance',ui.example({destination:'moon',trip:'1',speed:'1','signal-text':'Hello from Earth'}),
        grid(ui,target.group,distance.group,trip.group,speed.group),line);
      panel('A message to yourself',note(ui,'This is a local simulation. Your device does not contact a receiver.'),
        message.group,el('details',{},el('summary',{text:'Optional voice recording'}),actions(record,stop,clear),audioStatus),
        actions(start,cancelButton,report),progress,timerStatus,received,sound,
        details(ui,'Divide path length by the NIST CODATA vacuum light speed of 299,792.458 km/s. A return path doubles that distance. The timing file excludes the message.',
        'The mean Moon distance is 384,400 km. Mars examples use theoretical separations of 54.6 and 401 million km from Space.com, Distance to Mars. Real distances change.',
        'Device timers can run late, especially in a background tab. The model ignores signal processing and transmission time.'));
      for (const control of [target,distance,trip,speed,message]) control.addEventListener('input',update);
      function hidden() { if (document.hidden && waiting) forget(); }
      document.addEventListener('visibilitychange',hidden);
      ui.cleanup(()=>{document.removeEventListener('visibilitychange',hidden);forget();});
      ui.onRestore(()=>{forget();update();});
      update();
    }
  });
})();
