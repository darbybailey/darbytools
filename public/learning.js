/* Learning tools. Only voices explicitly reported as local by the browser are eligible. */
(() => {
  'use strict';
  const lines = text => text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const story = 'The rain stopped before lunch. We took a blue kite to the park. A little wind picked it up, and soon it rose above the trees.';
  function voiceControls(ui) {
    const {el,field,say,status,button,actions}=ui;
    const speech = window.speechSynthesis;
    const choice=field('voice','Device voice',{type:'select','data-skip':'true'});
    const speed=field('rate','Reading speed',{type:'select',options:[['0.65','Slow'],['0.85','Gentle'],['1','Normal'],['1.25','Fast'],['1.75','1.75×']],value:'0.85'});
    const note=status(), stopped=status();
    let voices=[], current=null;
    function refresh() {
      const preferred=choice.value;
      voices = speech ? speech.getVoices().filter(v=>v.localService===true) : [];
      choice.replaceChildren(...voices.map(v=>el('option',{value:v.voiceURI,text:v.name+' · '+v.lang})));
      if (voices.some(v=>v.voiceURI===preferred)) choice.value=preferred;
      if (!voices.length) choice.append(el('option',{text:'No local voice available'}));
      choice.disabled=!voices.length;
      say(note,voices.length?'Only voices your browser identifies as local are listed.':'No local speech voice detected. You can still read on screen.');
    }
    function stop() {
      if (current) { current=null; speech.cancel(); }
      say(stopped,'');
    }
    function speak(phrase, done) {
      const voice=voices.find(v=>v.voiceURI===choice.value);
      if (!voice || !window.SpeechSynthesisUtterance) {
        say(stopped,'A local device voice is needed to hear the words.',true);return;
      }
      stop();
      const request = new SpeechSynthesisUtterance(phrase);
      request.voice=voice;request.lang=voice.lang;request.rate=Number(speed.value);
      request.onend=()=>{if(current===request){current=null;say(stopped,'');if(done)done();}};
      request.onerror=()=>{if(current===request){current=null;say(stopped,'Playback stopped. Try another local voice.',true);}};
      current=request;say(stopped,'Reading aloud…');speech.speak(request);
    }
    const visibility=()=>{if(document.hidden)stop();};
    refresh();
    speech?.addEventListener?.('voiceschanged',refresh);
    document.addEventListener('visibilitychange',visibility);
    ui.cleanup(()=>{stop();speech?.removeEventListener?.('voiceschanged',refresh);document.removeEventListener('visibilitychange',visibility);});
    ui.onRestore(stop);
    return {speak,stop,controls:el('div',{class:'stack'},el('div',{class:'tiles'},choice.group,speed.group),note,actions(button('Stop voice',stop,true)),stopped)};
  }
  function passages(source) {
    const chunks=[];
    for(const paragraph of lines(source)) {
      for (let sentence of paragraph.match(/[^.!?。！？]+[.!?。！？]*/gu)||[paragraph]) {
        sentence=sentence.trim();
        while (sentence.length>200) {
          let i=sentence.lastIndexOf(' ',200);
          if (i<1) i=200;
          chunks.push(sentence.slice(0,i));sentence=sentence.slice(i).trim();
        }
        if(sentence)chunks.push(sentence);
      }
    }
    return chunks;
  }
  Darby.add({
    id:'read-it-aloud',name:'Read It Aloud',category:'Learning',icon:'book',
    description:'Listen to pasted text one passage at a time using an available local device voice.',
    keywords:'listen reading speaker voice text speech',
    mount(ui) {
      const {el,button,panel,field,actions,status,say,example}=ui;
      const text=field('passage','Text to read',{type:'textarea',rows:6,maxlength:20000});
      const display=el('p',{class:'reader',tabindex:-1}),line=status(),msg=status();
      let parts=[],index=0;
      const voice=voiceControls(ui);
      const prev=button('Previous',()=>move(-1),true), next=button('Next',()=>move(1),true);
      function show() {
        display.textContent=parts[index]||'';
        say(line,'Passage '+(index+1)+' of '+parts.length);
        prev.disabled=index===0;next.disabled=index===parts.length-1;
      }
      function move(n){voice.stop();index=Math.max(0,Math.min(parts.length-1,index+n));show();}
      function play(){voice.speak(parts[index],()=>{if(index<parts.length-1){index++;show();play();}});}
      panel('Choose a passage',example({passage:story}),text.group,
        actions(button('Prepare reader',()=>{
          parts=passages(text.value);index=0;voice.stop();
          if(!parts.length)return say(msg,'Enter some text first.',true);
          say(msg,'');box.hidden=false;show();display.focus();
        })),msg);
      const box=panel('Reader',line,display,actions(prev,next),voice.controls,
        actions(button('Read from here',play),button('Read this passage',()=>voice.speak(parts[index]),true)));
      box.hidden=true;
      text.addEventListener('input',()=>{voice.stop();box.hidden=true;});
    }
  });
  Darby.add({
    id:'kids-read-along',name:'Kids’ Read-Along',category:'Learning',icon:'heart',
    description:'Turn a few sentences into large word buttons. Tap a word to practice it aloud.',
    keywords:'children phonics literacy listen local voice school reading word',
    mount(ui) {
      const {el,button,panel,field,example,status,say}=ui;
      const text=field('reading','Short paragraph',{type:'textarea',maxlength:1600,rows:4});
      const page=el('div',{class:'word-page'}),big=el('div',{class:'big-word','aria-live':'polite'}),msg=status();
      const voice=voiceControls(ui);
      const build=()=>{
        voice.stop();const words=text.value.trim().split(/\s+/).filter(Boolean);
        if(!words.length || words.length>160)return say(msg,'Enter 1 to 160 words.',true);
        say(msg,'');result.hidden=false;page.replaceChildren();big.textContent='Select a word';
        for (const word of words) {
          const b=button(word,()=>{
            page.querySelectorAll('[aria-pressed=true]').forEach(n=>n.setAttribute('aria-pressed','false'));
            b.setAttribute('aria-pressed','true');big.textContent=word;voice.speak(word);
          },true);
          b.setAttribute('aria-pressed','false');page.append(b);
        }
        result.scrollIntoView({block:'start'});
      };
      panel('Your story',example({reading:story}),text.group,button('Make a reading page',build),msg);
      const result=panel('Practice words',big,page,voice.controls);result.hidden=true;
      text.addEventListener('input',()=>{voice.stop();result.hidden=true;});
    }
  });
  Darby.add({
    id:'study-cards',name:'Study Cards',category:'Learning',icon:'book',
    description:'Turn question and answer pairs into flash cards. Repeat the ones you missed.',
    keywords:'quiz study review flashcards teaching recall exam',
    mount(ui) {
      const {el,field,status,say,example,panel,actions,button}=ui;
      const pairs=field('pairs','Question | answer',{type:'textarea',rows:7,maxlength:48000,hint:'One pair per line, separated by a vertical bar. Up to 200 cards.'});
      const note=status(),count=status(),prompt=el('p',{class:'reader',tabindex:-1}),answer=el('p',{class:'reader answer'});
      let list=[],review=[],at=0;
      const reveal=button('Show answer',()=>{
        answer.hidden=false;reveal.hidden=true;rate.hidden=false;right.focus({preventScroll:true});
      });
      const right=button('I knew it',()=>score(true)), wrong=button('Practice again',()=>score(false),true);
      const rate=actions(right,wrong);
      function turn(){
        answer.hidden=true;reveal.hidden=false;rate.hidden=true;
        say(count,'Card '+(at+1)+' of '+list.length+' · '+review.length+' marked for practice');
        prompt.textContent=list[at][0];answer.textContent=list[at][1];prompt.focus();
      }
      function score(ok){
        if (!ok)review.push(list[at]);
        if(++at<list.length)return turn();
        rate.hidden=answer.hidden=reveal.hidden=true;
        prompt.textContent=(list.length-review.length)+' of '+list.length+' recalled.';
        say(count,review.length?'Repeat only the cards you marked for practice.':'All cards recalled this round.');
        retry.hidden=!review.length;
        prompt.focus();
      }
      const retry=button('Repeat missed cards',()=>{list=review;review=[];at=0;retry.hidden=true;turn();});
      function start(){
        const entries=lines(pairs.value).map(row=>row.split('|').map(s=>s.trim()));
        if(!entries.length||entries.length>200||entries.some(pair=>pair.length!==2||pair.some(t=>!t)))return say(note,'Check the question and answer on every line. Use a single | between them.',true);
        say(note,'');list=entries;review=[];at=0;board.hidden=false;retry.hidden=true;turn();
      }
      panel('Your deck',example({pairs:'Which direction is opposite north? | South\nHow many minutes are in two hours? | 120\nWhat is the plural of mouse? | Mice'}),pairs.group,
        actions(button('Start practice',start),button('Save card list',()=>ui.download('study-cards.txt',pairs.value),true)),note,
        el('small',{text:'Projects save the question list. Each practice session starts fresh.'}));
      const board=panel('Practice',count,prompt,answer,reveal,rate,retry);board.hidden=true;
      pairs.addEventListener('input',()=>board.hidden=true);
    }
  });
  Darby.add({
    id:'reading-pacer',name:'Reading Pacer',category:'Learning',icon:'clock',
    description:'Read in short groups of words at your own speed. Pause, step back or change the pace.',
    keywords:'focus reading wpm teleprompter timing practice presentation',
    mount(ui) {
      const {el,button,panel,field,actions,status,say,example}=ui;
      const script=field('source','Text to practice',{type:'textarea',maxlength:50000,rows:6});
      const speed=field('wpm','Words per minute',{type:'number',min:30,max:600,value:150,required:true});
      const size=field('chunk','Words at a time',{type:'number',min:1,max:24,value:6,required:true});
      const display=el('p',{class:'reader',tabindex:-1}),meter=el('progress',{max:1,value:0,'aria-label':'Reading progress'}),msg=status(),sub=status();
      let timer=0,words=[],position=0;
      function pause(){clearTimeout(timer);timer=0;play.textContent='Play';}
      function show(){
        const end=Math.min(words.length,position+Number(size.value));
        display.textContent=words.slice(position,end).join(' ');
        meter.value=end/words.length;prev.disabled=position<=0;next.disabled=end===words.length;
        say(sub,'Words '+(position+1)+'–'+end+' of '+words.length+' · '+Math.ceil(60*words.length/Number(speed.value))+' seconds total');
        return end;
      }
      function cycle(){
        const end=show();
        timer=setTimeout(()=>{if(end>=words.length){pause();return;}position=end;cycle();},60000*(end-position)/Number(speed.value));
      }
      function step(by){pause();position=Math.max(0,Math.min(words.length-1,position+by*Number(size.value)));show();}
      const play=button('Play',()=>{if(timer)return pause();play.textContent='Pause';cycle();});
      const prev=button('Back',()=>step(-1),true),next=button('Next',()=>step(1),true);
      const start=button('Prepare text',()=>{
        pause();
        if (!speed.reportValidity()||!size.reportValidity())return;
        words=script.value.split(/\s+/).filter(Boolean);
        if(!words.length)return say(msg,'Enter your text.',true);
        say(msg,'');position=0;reader.hidden=false;show();display.focus();
      });
      panel('Set your pace',example({source:story,wpm:150,chunk:6}),script.group,el('div',{class:'tiles'},speed.group,size.group),actions(start),msg);
      const reader=panel('Your text',display,meter,sub,actions(play,prev,next,button('Restart',()=>{pause();position=0;show();},true)));
      reader.hidden=true;
      [script,speed,size].forEach(c=>c.addEventListener('input',()=>{pause();reader.hidden=true;}));
      document.addEventListener('visibilitychange',pause);
      ui.cleanup(()=>{pause();document.removeEventListener('visibilitychange',pause);});
    }
  });
})();
