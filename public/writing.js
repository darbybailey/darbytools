// Darby Tools. These drafts are assembled locally from the writer's own words.
(() => {
  'use strict';
  const form = spec => Darby.form({category: 'Writing', ...spec});
  const line = (id, label, extras = {}) => [id, label, {maxlength: 120, ...extras}];
  const area = (id, label, extras = {}) => [id, label, {type: 'textarea', rows: 3, maxlength: 1200, ...extras}];
  const choice = (id, label, options) => [id, label, {type: 'select', options}];
  const join = (...parts) => parts.filter(Boolean).join('\n\n');
  const clean = s => s.trim().replace(/\s+/g, ' ');
  const key = s => clean(s).normalize('NFKC').toLowerCase();
  const phrase = s => clean(s).replace(/[.!?]+$/, '').trim();
  const stop = s => s && !/[.!?…]["'”’)]?$/.test(s) ? s + '.' : s;
  const hi = name => name ? 'Hi ' + name + ',' : 'Hello,';
  const sign = name => name ? 'Thanks,\n' + name : '';
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const rows = text => text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  function tuples(text, count, limit, label) {
    const lines = rows(text);
    check(lines.length && lines.length <= limit, 'Enter 1 to ' + limit + ' ' + label + ' rows.');
    return lines.map((s, i) => {
      const fields = s.split('|').map(clean);
      check(fields.length === count && fields.every(Boolean),
        'Check ' + label + ' row ' + (i + 1) + '. Use ' + count + ' parts separated by | and fill every part.');
      return fields;
    });
  }
  function unique(items, message) {
    check(new Set(items.map(key)).size === items.length, message);
  }
  function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s.startsWith('0000')) return false;
    const d = new Date(s + 'T00:00:00Z');
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === s;
  }

  form({
    id: 'reply-helper', name: 'Reply Helper', icon: 'message',
    description: 'Accept, decline, ask a question or buy time with a short, editable reply.',
    keywords: 'email text respond postpone polite invitation request delay',
    title: 'What do you want to say?',
    fields: [
      line('toName', 'Who is it for?', {placeholder:'First name or leave blank'}),
      line('subjectLine', 'What did they ask about?', {required:true, placeholder:'the volunteer shift on Friday'}),
      choice('decision', 'Your answer', [['yes','Yes'],['no','No'],['ask','I need a detail'],['later','I need more time']]),
      area('nextLine', 'One detail or a next step', {hint:'For a question, type what you need to know. If you need more time, give a time to follow up.'}),
      line('fromName', 'Your name')
    ],
    sample: {toName:'Parker', subjectLine:'the reading group', decision:'ask', nextLine:'Would I be leading the discussion or taking notes?', fromName:'Sam'},
    go: 'Draft my reply', result: 'Your reply',
    build(v) {
      const subject = phrase(v.subjectLine);
      check(subject, 'Add a few words about the request.');
      const lead = 'Thanks for reaching out about ' + subject + '.';
      const more = v.nextLine;
      if (v.decision === 'ask') {
        check(phrase(more), 'Type the question you would like to ask.');
        return join(hi(v.toName), lead + ' Could you clarify one thing for me?', phrase(more) + '?', sign(v.fromName));
      }
      if (v.decision === 'later') check(more, 'Add a sentence about when you can follow up.');
      const answer = {
        yes: 'Yes, that works for me.',
        no: 'I appreciate you asking. I have to say no this time.',
        later: 'I need a little more time to give you a firm answer.'
      };
      return join(hi(v.toName), lead + ' ' + answer[v.decision], stop(more), sign(v.fromName));
    }
  });

  form({
    id: 'lesson-handout', name: 'Lesson Handout', category: 'Learning', icon: 'book',
    description: 'Make a study guide, a matching quiz and a separate answer key from your vocabulary list.',
    keywords: 'education lesson teacher quiz test study school class print worksheet definitions',
    title: 'Build a class activity',
    fields: [
      line('lesson', 'Lesson title', {required:true}),
      area('pairs', 'Terms and meanings', {required:true, rows:5, maxlength:3000, hint:'Enter 2 to 8 lines. Separate each term from its meaning with |. Keep definitions distinct.',placeholder:'Plot | What happens in the story'}),
      line('practice', 'A practice question', {placeholder:'How would a different narrator change this scene?', maxlength:300}),
      choice('edition', 'What should the page include?', [['study','Study guide'],['quiz','Quiz without answers'],['key','Teacher answer key']])
    ],
    sample: {lesson:'Inside a story',pairs:'Setting | Where and when the story takes place\nNarrator | The voice telling the story\nConflict | A struggle between opposing forces\nPlot | The sequence of events',practice:'How could changing the setting create a different conflict?',edition:'quiz'},
    go: 'Make handout', result: 'Your handout',
    build(v) {
      const terms = tuples(v.pairs, 2, 8, 'vocabulary');
      check(terms.length >= 2, 'Enter at least two terms.');
      unique(terms.map(t => t[0]), 'Give each term a different name.');
      unique(terms.map(t => t[1]), 'Give each term a different meaning so every answer is unique.');
      const page = v.lesson + '\nName __________________________   Date __________';
      const task = v.practice && v.practice + '\n\n__________________________________________________';
      if (v.edition === 'study') {
        return join(page, ...terms.map(([t,d],i) => (i+1) + '. ' + t + '\n' + stop(d)), task);
      }
      // A stable order keeps separately printed keys in sync with the student quiz.
      const order = terms.map((_, i) => i);
      let seed = 17;
      for (const ch of JSON.stringify(terms)) seed = (Math.imul(31,seed) + ch.charCodeAt(0)) >>> 0;
      for (let i=order.length-1; i>0; --i) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        const j = seed % i;
        [order[i], order[j]] = [order[j], order[i]];
      }
      const letter = i => String.fromCharCode(65 + i);
      if (v.edition === 'key') {
        return join(v.lesson + '\nTeacher answer key',
          ...terms.map(([term,def],i) => (i+1) + '. ' + term + '  (' + letter(order.indexOf(i)) + ')\n' + stop(def)),
          v.practice && 'Discuss the open question with the class.\n' + v.practice);
      }
      return join(page, 'Write the letter of the matching meaning beside each term.',
        terms.map(([term],i) => (i+1) + '. ____  ' + term).join('\n'),
        order.map((idx,i) => letter(i) + '. ' + stop(terms[idx][1])).join('\n'), task);
    }
  });

  form({
    id:'a-week-of-posts', name:'A Week of Posts', icon:'calendar',
    description:'Plan seven short posts around one offer, with prompts for your own photos.',
    keywords:'social media business campaign marketing promotion week caption drafts',
    title:'One week, one offer',
    fields:[
      line('offer','What do you offer?', {required:true, placeholder:'beginner pottery classes', hint:'Use a noun phrase that fits after “we offer”.',maxlength:90}),
      line('detail','What is one detail worth knowing?', {placeholder:'We keep four seats at each table.',maxlength:180}),
      line('tip','One useful tip', {placeholder:'Wear clothes you can get muddy.',maxlength:180}),
      line('invitation','How can someone get started?', {placeholder:'Ask us for the next workshop date.',maxlength:180}),
      choice('visuals','Include photo ideas?', [['none','Drafts only'],['ideas','Add separate photo suggestions']])
    ],
    sample:{offer:'beginner pottery classes',detail:'Each class has room for four people.',tip:'Bring an apron and a small towel.',invitation:'Write to us for the next class date.',visuals:'ideas'},
    go:'Plan my posts', result:'Seven drafts to review',
    build(v) {
      const offer = phrase(v.offer);
      check(offer, 'Describe what you offer in a few words.');
      const start = stop(v.invitation) || 'Ask us how to get started.';
      const posts = [
        ['Monday','New here? We offer ' + offer + '. ' + start],
        ['Tuesday','What would you like to know about ' + offer + '? Leave a question for us below.'],
        ['Wednesday','A closer look at our ' + offer + '. ' + (stop(v.detail) || 'What would you like us to show behind the scenes?')],
        ['Thursday','Thinking about ' + offer + '? ' + (stop(v.tip) || 'Tell us what you hope to get out of it, and what might get in the way.')],
        ['Friday','Know someone looking for ' + offer + '? Send this their way. ' + start],
        ['Saturday','If you could change one thing about ' + offer + ', what would you choose?'],
        ['Sunday','Planning the week ahead? If ' + offer + ' made your list, we would love to hear from you. ' + start]
      ];
      const ideas = 'Photo ideas for your own images\nMonday  Your workspace\nTuesday  A common question on a card\nWednesday  A detail up close\nThursday  Your tip in action\nFriday  A finished example\nSaturday  Two options side by side\nSunday  Preparations for next week';
      return join(...posts.map(([day,text]) => day + '\n' + text), v.visuals === 'ideas' && ideas);
    }
  });

  form({
    id:'parent-note',name:'Parent Note',icon:'people',category:'Learning',
    description:'Turn a classroom observation and a next step into a short note for a family.',
    keywords:'family letter school classroom teacher communication progress',
    title:'Write to a family',
    fields:[
      choice('purpose','Purpose',[['progress','Share progress'],['support','Ask for support'],['update','Share a class update']]),
      line('family','Greeting name',{hint:'Use a first name or leave blank. Omit sensitive details.'}),
      area('observation','What did you notice?', {required:true,placeholder:'Our group tried two ways to explain the ending.'}),
      area('plan','What will happen next?',{required:true,placeholder:'Tomorrow we will compare the two endings.'}),
      line('question','One question for the family',{placeholder:'What stories are getting the most requests at home?',maxlength:220}),
      line('teacher','Your name')
    ],
    sample:{purpose:'progress',family:'',observation:'Your reader paused to explain why the character changed her mind.',plan:'This week we will find clues in other stories.',question:'Is there a favorite story you would like us to include?',teacher:'Ms. Rivera'},
    go:'Make a family note',result:'Check the recipient and wording',
    build(v) {
      const openings = {
        progress:'I wanted to share a moment of progress.',
        support:'Could we work together on something I noticed in class?',
        update:'Here is a quick update from our classroom.'
      };
      const question = phrase(v.question);
      return join(hi(v.family), openings[v.purpose] + ' ' + stop(v.observation), stop(v.plan),
        question ? question + '?' : v.purpose === 'support' && 'What has worked well at home?',
        'Thank you for being part of our classroom.' + (v.teacher ? '\n' + v.teacher : ''));
    }
  });

  form({
    id:'feedback-helper',name:'Feedback Helper',icon:'check',category:'Learning',
    description:'Expand your own comment codes into individual feedback drafts with the marks you entered.',
    keywords:'teacher grading scores comment bank classroom rubric student bulk',
    title:'Use your own comment bank',
    fields:[
      line('assignment','Assignment',{required:true}),
      area('codes','Comment bank',{rows:5,required:true,maxlength:8000,hint:'One code | comment per line. Use short codes with no spaces or commas.'}),
      area('learners','Marks and codes',{rows:5,required:true,maxlength:6000,hint:'One alias | mark | codes per line, up to 50. Separate codes with commas. Keep the source file private.'}),
      line('onlyLearner','Show just one alias',{hint:'Leave blank for a private list. Enter one alias to make a draft you can share separately.'})
    ],
    sample:{assignment:'Scene study',codes:'D | Your description makes the setting easy to picture.\nQ | Add a quotation to support your point.\nE | Your ending brings the scene together.',learners:'Reader A | 8/10 | D, Q\nReader B | Complete | E, D',onlyLearner:''},
    go:'Expand feedback',result:'Check each draft before sharing',
    build(v) {
      const bank = new Map();
      for (const [code,comment] of tuples(v.codes, 2, 40, 'comment')) {
        check(!/[\s,]/.test(code) && code.length<=24, 'Use a short comment code without spaces or commas.');
        check(!bank.has(key(code)), 'Each comment code must appear only once in the bank.');
        check(comment.length<=400, 'Keep each comment within 400 characters.');
        bank.set(key(code),stop(comment));
      }
      const people = tuples(v.learners, 3, 50, 'feedback');
      unique(people.map(p=>p[0]), 'Use a distinct alias for each learner.');
      if (v.onlyLearner) check(people.some(([name])=>key(name)===key(v.onlyLearner)), 'Use an alias from the marks list.');
      return people.map(([name,mark,codeList],i) => {
        const codes = codeList.split(',').map(key);
        check(codes.length<=8 && codes.every(c=>bank.has(c)), 'Check the comment codes in feedback row ' + (i+1) + '. Choose up to eight codes from your bank.');
        unique(codes, 'A comment is repeated in feedback row ' + (i+1) + '.');
        if (v.onlyLearner && key(name)!==key(v.onlyLearner)) return '';
        return join(name + '  /  ' + v.assignment, 'Mark  ' + mark, ...codes.map(c=>bank.get(c)));
      }).filter(Boolean).join('\n\n--------------------\n\n');
    }
  });

  form({
    id:'review-replies',name:'Review Replies',icon:'star',
    description:'Draft a public thank-you or service follow-up using one detail you choose to share.',
    keywords:'customer public review response small business shop complaint',
    title:'Reply in your own name',
    fields:[
      choice('sentiment','How did the visit go?', [['positive','Positive'],['mixed','Mixed'],['concern','A concern']]),
      line('reviewTopic','Which public detail should the reply mention?',{required:true,hint:'Use a short phrase such as “the wait at pickup”. Leave out names, order numbers and private messages.'}),
      area('response','What would you like them to know?',{required:true,hint:'Use a specific detail or an action you can confirm.'}),
      line('contact','Optional next step',{placeholder:'Please contact the front desk privately.'}),
      line('byline','Your public name or team',{required:true})
    ],
    sample:{sentiment:'mixed',reviewTopic:'the long wait for a fitting',response:'We have added an afternoon fitting slot.',contact:'Please call the shop if you would like help choosing a time.',byline:'Lee, Alterations Team'},
    go:'Draft public reply',result:'Review before posting',
    build(v) {
      const topic = phrase(v.reviewTopic);
      check(topic, 'Name one detail to mention in the reply.');
      const intro = {
        positive:'Thank you for the kind words about ' + topic + '.',
        mixed:'Thanks for sharing both sides of your experience. We appreciate the feedback about ' + topic + '.',
        concern:'Thank you for bringing ' + topic + ' to our attention. I am sorry this was a frustrating experience.'
      };
      return join(intro[v.sentiment], [stop(v.response),stop(v.contact)].filter(Boolean).join(' '), v.byline);
    }
  });

  form({
    id:'day-off-switch',name:'Day Off Switch',icon:'clock',
    description:'Prepare email and chat away messages, a calendar block to copy and a sign-off checklist.',
    keywords:'out of office vacation autoresponder away work break leave boundaries',
    title:'Plan your time away',
    fields:[
      ['awayStart','First day away',{type:'date',required:true}],
      ['awayBack','First day back',{type:'date',required:true,hint:'Use local dates. Copy the finished block into your own calendar.'}],
      line('coverage','Optional urgent contact',{placeholder:'the service desk',hint:'Only include a contact you have permission to share.'}),
      line('writer','Your name')
    ],
    sample:{awayStart:'2027-02-12',awayBack:'2027-02-15',coverage:'the front desk',writer:'Alex'},
    go:'Prepare my sign-off',result:'Ready to set up yourself',
    build(v) {
      check(validDate(v.awayStart) && validDate(v.awayBack) && v.awayBack > v.awayStart, 'Choose a return date after your first day away.');
      const format = new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long',month:'long',day:'numeric',year:'numeric'});
      const back = format.format(new Date(v.awayBack));
      const last = new Date(+new Date(v.awayBack) - 86400000).toISOString().slice(0,10);
      const span = v.awayStart === last ? v.awayStart : v.awayStart + ' through ' + last;
      const cover = v.coverage ? ' For urgent matters, contact ' + stop(v.coverage) : '';
      return join('Email reply\nThank you for your message. I am away and will return on ' + back + '.' + cover + (v.writer ? '\n\n' + v.writer : ''),
        'Chat status\nAway until ' + v.awayBack + '.' + cover,
        'Calendar block\nOut of office\n' + span + ' · All day · Busy',
        'Before leaving\n[ ] Add the calendar block.\n[ ] Set email and chat replies to expire when you return.\n[ ] Pause work alerts and choose who can reach you.\n[ ] Check that your usual alerts resume on ' + v.awayBack + '.');
    }
  });

  form({
    id:'story-starter',name:'Story Starter',icon:'book',
    description:'Put life events in order, keep sources beside them and prepare family interview questions.',
    keywords:'ancestor family biography memory genealogy oral history timeline sources',
    title:'Whose story are you tracing?',
    fields:[
      line('subjectName','Name or nickname',{required:true}),
      area('events','Events and their sources',{required:true,rows:6,maxlength:16000,
        hint:'One per line. Use year or YYYY-MM-DD | record or memory | event | source. Use ? for an unknown date. Enter up to 60 events.',
        placeholder:'1950 | record | Moved to Oak Street | City directory, page 9'}),
      line('mystery','A question you already have',{maxlength:240})
    ],
    sample:{subjectName:'Rae',events:'1962 | memory | Sold the first bowl at the county fair | Cousin Jo, recorded in 1998\n1948-05-03 | record | Joined the pottery club | Club minutes, page 2\n? | memory | Built a kiln behind the shed | Family interview, tape 4',mystery:'Who taught Rae to throw a pot?'},
    go:'Arrange the story',result:'Timeline and interview prompts',
    build(v) {
      const timeline = tuples(v.events,4,60,'event').map(([date,kind,event,source],i) => {
        check(date==='?' || (/^\d{4}$/.test(date) && date!=='0000') || validDate(date), 'Check the date in event row ' + (i+1) + '. Use a year, a real YYYY-MM-DD date or ?.');
        const type = key(kind);
        check(['memory','record'].includes(type),'Use record or memory in event row ' + (i+1) + '.');
        return {date,type,event,source};
      });
      // Group undated entries last. Annual dates do not imply January 1.
      timeline.sort((a,b)=>a.date<b.date ? -1 : a.date>b.date ? 1 : 0);
      const dated = timeline.filter(e=>e.date!=='?');
      const recollection = timeline.find(e=>e.type==='memory');
      const undated = timeline.find(e=>e.date==='?');
      const gap = dated.slice(1).map((b,i)=>{
        const a = dated[i];
        return {a,b,years:Number(b.date.slice(0,4))-Number(a.date.slice(0,4))};
      }).sort((a,b)=>b.years-a.years)[0];
      const prompts = [
        phrase(v.mystery) && phrase(v.mystery) + '?',
        'How did “' + timeline[0].event + '” change things for ' + v.subjectName + '?',
        gap && gap.years>1 && 'What might fill the gap between ' + gap.a.date + ' and ' + gap.b.date + '?',
        recollection && 'Could another witness or record help check this memory? “' + recollection.event + '”',
        undated && 'What happened just before or after “' + undated.event + '”?',
        'Which part of the story would ' + v.subjectName + ' tell differently?'
      ].filter(Boolean);
      return join(v.subjectName + ' / Life events',
        'Dates are as supplied. A year alone leaves the order within that year open.',
        ...timeline.map((e,i) => '[' + (i+1) + '] ' + (e.date==='?'?'Date unknown':e.date) + ' · ' +
          (e.type==='record'?'Record':'Recollection') + '\n' + stop(e.event) + '\nSource  ' + e.source),
        'Interview questions', prompts.map((s,i)=>(i+1) + '. ' + s).join('\n'));
    }
  });

  function seconds(time) {
    const match = /^(?:(\d{1,3}):)?(\d{1,2}):([0-5]\d)$/.exec(time);
    if (!match || match[1] && +match[2]>=60) return NaN;
    return +(match[1]||0) * 3600 + +match[2] * 60 + +match[3];
  }
  function clock(n) {
    const pair = x => String(x).padStart(2,'0');
    return (n>=3600 ? pair(Math.floor(n/3600)) + ':' : '') + pair(Math.floor(n/60)%60) + ':' + pair(n%60);
  }
  form({
    id:'show-notes',name:'Show Notes',icon:'mic',
    description:'Format episode notes and check that your chapter times fit the recording.',
    keywords:'podcast chapters markers transcript timestamps episode description publishing',
    title:'Prepare an episode page',
    fields:[
      line('episodeName','Episode title',{required:true}),
      area('summaryText','Your summary',{required:true,maxlength:4000}),
      line('runtime','Recording length',{required:true,placeholder:'32:10',hint:'Use minutes and seconds, or hours, minutes and seconds.'}),
      area('chapters','Your chapter markers',{required:true,rows:5,maxlength:10000,hint:'One start time and title per line, up to 100. Start at 00:00. Times come from your notes.',placeholder:'00:00 Opening\n01:30 Interview'}),
      area('credits','Credits or links',{maxlength:3000}),
      area('transcript','Optional transcript',{maxlength:180000,hint:'Paste text you have permission to publish.'})
    ],
    sample:{episodeName:'A morning at the pottery studio',summaryText:'Mara demonstrates how a lump of clay becomes a bowl.',runtime:'18:40',chapters:'00:00 The first wheel\n02:15 Centering the clay\n09:00 Shaping the rim\n14:25 Drying and firing',credits:'Hosted by Rowan. Guest demonstration by Mara.',transcript:''},
    go:'Format show notes',result:'Episode notes',
    build(v) {
      const length = seconds(v.runtime);
      check(length>0,'Enter the recording length as MM:SS or HH:MM:SS.');
      const lines = rows(v.chapters);
      check(lines.length>0 && lines.length<=100,'Enter 1 to 100 chapters.');
      let last = -1;
      const chapters = lines.map((text,i)=>{
        const m = /^(\S+)\s+(.+)$/.exec(text);
        const time = m ? seconds(m[1]) : NaN;
        check(Number.isFinite(time),'Check chapter ' + (i+1) + '. Use MM:SS or HH:MM:SS followed by a title.');
        check(i>0 || time===0,'Start the first chapter at 00:00.');
        check(time>last,'Chapter ' + (i+1) + ' must start after the preceding chapter.');
        check(time<length,'Chapter ' + (i+1) + ' must start before the recording ends.');
        last = time;
        return clock(time) + ' ' + m[2];
      });
      return join(v.episodeName, v.summaryText, 'Duration  ' + clock(length),
        'Chapters\n' + chapters.join('\n'), v.credits && 'Credits and links\n' + v.credits,
        v.transcript && 'Transcript\n' + v.transcript);
    }
  });

  form({
    id:'write-like-me',name:'Write Like Me',icon:'pen',
    description:'Measure sentence and paragraph length in your writing and make an editable style guide.',
    keywords:'author writing voice profile tone writing sample assistant style readability',
    title:'Describe your writing style',
    fields:[
      area('prose','A sample of your own writing',{required:true,rows:7,maxlength:40000,
        hint:'Use at least 25 words. Separate paragraphs with a blank line. The guide omits the sample, but saving a project includes it.'}),
      line('reader','Who will read it?',{required:true}),
      line('quality','How should it sound?',{required:true,placeholder:'Plainspoken and curious'}),
      area('prefer','Phrases or habits to keep',{placeholder:'Put the most important detail first.'}),
      area('avoid','Things to avoid',{placeholder:'Long introductions and sales language.'})
    ],
    sample:{prose:'The book arrived in a brown paper bag. I opened it at the kitchen table and found a pressed violet inside.\n\nWhere did it come from? On the back page, a name was written in pencil.',reader:'Readers of my neighborhood newsletter',quality:'Direct and warm',prefer:'Use concrete details. Ask an occasional question.',avoid:'Long introductions.'},
    go:'Build my style guide',result:'Editable writing guide',
    build(v) {
      const words = text => (text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}’'-]*/gu)||[]).length;
      const paragraphs = v.prose.split(/\n\s*\n/).filter(words);
      const sentences = paragraphs.flatMap(p=>p.split(/[.!?。！？]+(?:["”’']+)?(?:\s+|$)/)).map(words).filter(Boolean);
      const count = words(v.prose);
      check(count>=25,'Include at least 25 words of your writing.');
      const ordered = sentences.slice().sort((a,b)=>a-b);
      const mid = Math.floor(ordered.length/2);
      const median = (ordered[mid] + ordered[Math.floor((ordered.length-1)/2)])/2;
      return join('Writing guide', 'Audience\n' + v.reader,'Tone\n' + stop(v.quality),
        'Rhythm in my sample\n' + count + ' words across ' + sentences.length + (sentences.length===1?' sentence':' sentences') +
        ' and ' + paragraphs.length + (paragraphs.length===1?' paragraph.':' paragraphs.') +
        '\nMedian sentence length  ' + median + ' words\nShortest and longest  ' + ordered[0] + ' and ' + ordered[ordered.length-1] + ' words' +
        '\nAverage paragraph length  ' + Math.round(count/paragraphs.length) + ' words',
        'Use these estimates as a guide. Punctuation and blank lines determine the counts.',
        v.prefer && 'Keep\n' + stop(v.prefer), v.avoid && 'Avoid\n' + stop(v.avoid));
    }
  });

  form({
    id:'class-and-meeting-notes',name:'Class and Meeting Notes',icon:'people',category:'Learning',
    description:'Organize typed notes, decisions and questions. Group follow-up tasks by owner.',
    keywords:'agenda meeting minutes class lecture homework action items assignments recap',
    title:'Assemble notes from your text',
    fields:[
      line('sessionTitle','Class or meeting',{required:true}),
      ['sessionDate','Session date',{type:'date'}],
      area('sessionNotes','What happened?', {required:true,rows:5,maxlength:36000,hint:'Paste your own notes or approved text. This tool uses what you type and does not record anyone.'}),
      area('decisions','Key points or decisions',{hint:'One per line.',maxlength:4000}),
      area('followUps','Follow-up tasks',{rows:4,hint:'Enter owner | action | due date or timing. One task per line. Use “open” if timing is undecided.',maxlength:10000}),
      area('openQuestions','Questions to revisit',{hint:'One per line.',maxlength:4000}),
      choice('audience','Include in the copy',[['full','All notes'],['brief','Key points, tasks and questions only'],['tasks','Only the tasks by owner']])
    ],
    sample:{sessionTitle:'Library reading circle',sessionDate:'2027-02-10',sessionNotes:'We tried three seating arrangements. The long table made it easier to share books.',decisions:'Use the long table next time.\nChoose a short story for March.',followUps:'Jo | Ask about room access | Thursday\nLee | Find two short stories | March 1\nJo | Collect the bookmarks | Next gathering',openQuestions:'Which story will fit in twenty minutes?',audience:'full'},
    go:'Organize my notes',result:'Session notes to review',
    build(v) {
      const title = [v.sessionTitle,v.sessionDate].filter(Boolean).join(' · ');
      const groups = new Map();
      const tasks = v.followUps ? tuples(v.followUps,3,80,'task') : [];
      for (const [owner,task,due] of tasks) {
        const id = key(owner);
        if (!groups.has(id)) groups.set(id,[owner]);
        groups.get(id).push('[ ] ' + task + '  (' + due + ')');
      }
      const todo = groups.size && join('Follow-up by owner', ...Array.from(groups.values(),g=>g.join('\n')));
      if (v.audience==='tasks') {
        check(todo,'Enter at least one follow-up task for a task list.');
        return join(title,todo);
      }
      const points = (heading,text) => text && heading + '\n' + rows(text).map(s=>'- ' + s).join('\n');
      if (v.audience==='brief') check(v.decisions || v.openQuestions || todo,'Add a key point, task or question for a brief.');
      return join(title,points('Key points and decisions',v.decisions),todo,
        points('Open questions',v.openQuestions),v.audience==='full' && 'Session notes\n' + v.sessionNotes);
    }
  });

  form({
    id:'escape-plan',name:'Escape Plan',icon:'check',
    description:'Turn one repeated chore into a reusable checklist or a brief for an assistant.',
    keywords:'delegate handoff repeat weekly process assistant instructions AI prompt manual',
    title:'Choose one task to hand off',
    fields:[
      line('chore','What needs doing?',{required:true,placeholder:'Prepare next week’s reading list'}),
      area('materials','What will you provide?',{required:true,hint:'Describe the inputs. Omit passwords, personal records and private links.'}),
      area('steps','How do you do it?',{required:true,rows:5,hint:'One step per line, up to 30.'}),
      area('limits','What should stay under your control?',{required:true}),
      line('deliverable','What should the result look like?',{required:true,maxlength:300}),
      choice('handoff','Format',[['manual','Checklist for a person'],['assistant','Brief to copy into an assistant']])
    ],
    sample:{chore:'Prepare the reading list',materials:'A list of approved books with author names and page counts.',steps:'Group titles by reading level.\nSort by the number of pages.\nFlag missing author names.',limits:'Keep all titles on the approved list. Leave the final selection to me.',deliverable:'A table with a separate section for missing details.',handoff:'assistant'},
    go:'Build my instructions',result:'Review before sharing',
    build(v) {
      const steps = rows(v.steps);
      check(steps.length>0 && steps.length<=30,'Enter 1 to 30 steps.');
      const ai = v.handoff==='assistant';
      return join(v.chore,
        ai && 'Prepare a draft for my review. Work only from the information I provide. If a necessary detail is missing, ask me for it.',
        'Inputs\n' + v.materials,
        'Steps\n' + steps.map((s,i)=>(ai? (i+1) + '. ':'[ ] ') + stop(s)).join('\n'),
        'Limits\n' + stop(v.limits), 'Finished result\n' + stop(v.deliverable),
        ai ? 'Return the draft and list any unresolved questions. Stop before sending, publishing, spending money or changing files.' :
          'Final check\n[ ] Compare the result to the inputs.\n[ ] Mark unresolved questions.\n[ ] Ask for approval before sharing.');
    }
  });

  form({
    id:'post-everywhere',name:'Post Everywhere',icon:'message',
    description:'Adapt one announcement for a short post, a longer caption and an email. Copy them yourself.',
    keywords:'social media announcement platform email newsletter caption crosspost publishing draft',
    title:'Prepare three versions',
    fields:[
      line('headline','Headline or subject',{required:true,maxlength:95}),
      line('summaryLine','One-sentence announcement',{required:true,maxlength:240}),
      area('bodyCopy','Additional details for the caption and email',{required:true,rows:4,maxlength:3600}),
      line('callToAction','What should people do next?',{required:true,maxlength:150}),
      line('moreInfo','Optional public link',{maxlength:600,placeholder:'https://example.org/event',hint:'A complete public link beginning with https://. It stays plain text.'}),
      line('teamName','Sender or team name'),
      ['shortLimit','Your short-post character limit',{type:'number',min:40,max:2000,step:1,value:280,required:true,hint:'Counts Unicode code points, including spaces and line breaks. Services may count links and symbols differently.'}]
    ],
    sample:{headline:'Saturday print workshop',summaryLine:'The Saturday print workshop is back at the studio.',bodyCopy:'We will try two simple printing techniques. The studio supplies the paper and ink.',callToAction:'Reserve a place at the front desk.',moreInfo:'https://example.org/print',teamName:'Hillside Studio',shortLimit:280},
    go:'Prepare three drafts',result:'Drafts for manual posting',
    build(v) {
      if (v.moreInfo) {
        let link;
        try { link = new URL(v.moreInfo); } catch { /* Validation message below. */ }
        check(link && /^https:\/\//i.test(v.moreInfo) && !/\s/.test(v.moreInfo) && !link.username && !link.password,
          'Enter a public https:// link without spaces or account details.');
      }
      const short = [stop(v.summaryLine),stop(v.callToAction),v.moreInfo].filter(Boolean).join(' ');
      const length = Array.from(short).length;
      check(Number.isInteger(+v.shortLimit) && +v.shortLimit>=40 && +v.shortLimit<=2000,'Choose a limit from 40 to 2,000.');
      check(length<=+v.shortLimit, 'The short post is ' + length + ' characters. Shorten it by ' + (length - Number(v.shortLimit)) + ' or raise your limit.');
      return join('Short post  (' + length + ' characters)\n' + short,
        'Caption\n' + join(v.headline,v.bodyCopy,stop(v.callToAction),v.moreInfo),
        'Email\nSubject  ' + v.headline,
        'Hello,',stop(v.summaryLine),v.bodyCopy,stop(v.callToAction),v.moreInfo,sign(v.teamName));
    }
  });

  form({
    id:'let-it-go',name:'Let It Go',icon:'heart',
    description:'Sort a private list into next steps, later tasks and requests for help. Leave dropped items out.',
    keywords:'mental load brain dump sort tasks to do defer delegate priorities declutter',
    title:'Choose what to keep',
    fields:[
      area('thoughts','Your list',{required:true,rows:7,maxlength:15000,
        hint:'Enter now, later, help or drop, then | and one item. Add a second | for timing or a helper. Up to 80 lines. Saved projects include dropped items. The finished text omits them.'}),
      choice('scope','Include in the finished text',[['all','All kept tasks'],['now','Only next steps'],['help','Only requests for help']])
    ],
    sample:{thoughts:'later | Mend the tote bag | Next rainy day\nnow | Return library books | Before lunch\nhelp | Bring extra folding chairs | Club volunteers\ndrop | Sort old flyers',scope:'all'},
    go:'Sort my list',result:'Your kept tasks',
    build(v) {
      const list = rows(v.thoughts);
      check(list.length && list.length<=80,'Enter 1 to 80 items.');
      const groups = new Map([['now',[]],['later',[]],['help',[]]]);
      list.forEach((line,i)=>{
        const fields = line.split('|').map(clean);
        const kind = key(fields[0]);
        check([2,3].includes(fields.length) && fields.every(Boolean) && (kind==='drop' || groups.has(kind)),
          'Check item ' + (i+1) + '. Enter now, later, help or drop, then | and a task. Timing or a helper is optional.');
        if (kind==='drop') return;
        const [,task,when] = fields;
        groups.get(kind).push('[ ] ' + task + (when ? '  (' + when + ')' : ''));
      });
      const headings = {now:'Next steps',later:'For later',help:'Requests for help'};
      const output = [...groups].filter(([k,a])=>a.length && (v.scope==='all' || k===v.scope))
        .map(([k,a])=>headings[k] + '\n' + a.join('\n'));
      return output.length ? join(...output) : 'No tasks in this selection.';
    }
  });

  form({
    id:'voicemail-list',name:'Voicemail List',icon:'phone',
    description:'Turn typed message slips into a callback queue using the priorities you assign.',
    keywords:'voicemail follow up phone queue calls secretary receptionist messages',
    title:'Type the messages you want to return',
    fields:[
      area('slips','Message slips',{rows:7,maxlength:16000,required:true,
        hint:'One line per message. Use alias | first, today or later | reason | next step. Up to 60. This tool has no access to calls or recordings.'}),
      choice('queueView','Show',[['all','Full callback queue'],['first','First priority only'],['today','First and today']]),
      choice('queueDetails','Include',[['full','Reason and next step'],['minimal','Alias and next step only']])
    ],
    sample:{slips:'Studio | today | Check paper stock | Ask about blue paper\nPrint shop | first | Pickup moved | Confirm a new time\nBook club | later | Reading list | Offer two titles',queueView:'all',queueDetails:'full'},
    go:'Make callback queue',result:'Calls to return',
    build(v) {
      const groups = new Map([['first',[]],['today',[]],['later',[]]]);
      tuples(v.slips,4,60,'message').forEach(([alias,priority,reason,next],index)=>{
        const group = groups.get(key(priority));
        check(group,'Use first, today or later in message row ' + (index+1) + '.');
        group.push('[ ] ' + alias + (v.queueDetails==='full' ? '\n    ' + stop(reason) : '') + '\n    Next  ' + stop(next));
      });
      const labels = {first:'Call first',today:'Today',later:'Later'};
      const count = {first:1,today:2,all:3}[v.queueView];
      return join(...[...groups].slice(0,count).filter(([,items])=>items.length)
        .map(([k,items])=>labels[k] + '  (' + items.length + ')\n' + items.join('\n\n'))) || 'No calls in this selection.';
    }
  });

  Darby.add({
    id:'script-desk',name:'Script Desk',category:'Writing',icon:'paper',
    description:'Edit a Fountain screenplay, jump to scenes, count words and save a local .fountain file.',
    keywords:'screenwriting script screenplay plain text scenes draft fountain script editor',
    mount(ui) {
      const {el,button,field,panel,actions,say,status,download,alive} = ui;
      const input = field('scriptFile','Optional local text or Fountain file',{
        type:'file', accept:'.fountain,.txt,text/plain', hint:'Choose a UTF-8 file up to 1 MiB. Opening it replaces the text below.'
      });
      const script = field('screenplay','Screenplay',{
        type:'textarea',rows:16,maxlength:300000,
        hint:'Up to 300,000 characters. Use INT. or EXT. for scene headings, or start a scene with a single period. The outline is a quick scan of heading lines.',
        placeholder:'INT. KITCHEN - MORNING\n\nA kettle whistles.'
      });
      const outline = field('sceneJump','Scene list',{type:'select','data-skip':'true'});
      const counts = el('p',{class:'metric'});
      const msg = status();
      let scenes = [];
      let original = null;
      let version = 0;
      function update() {
        const text = script.value;
        const words = (text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}’'-]*/gu) || []).length;
        scenes = [];
        const headings = /^(?:[ \t]*)(?:(?:INT\.?\/EXT|EXT\.?\/INT|INT|EXT|I\/E|EST)(?:\.[ \t]*|[ \t]+)|\.(?!\.))[^\n]+/gim;
        for (const match of text.matchAll(headings)) {
          scenes.push({start:match.index, text:match[0]});
        }
        counts.textContent = words + (words===1?' word':' words') + ' · ' + scenes.length + (scenes.length===1?' scene':' scenes');
        const tooMany = scenes.length>500;
        outline.replaceChildren(el('option',{value:'',text:tooMany?'More than 500 headings':scenes.length?'Choose a scene':'No headings yet'}));
        outline.disabled = !scenes.length || tooMany;
        if (!tooMany) {
          scenes.forEach((scene,i)=>outline.append(el('option',{value:String(i),text:(i+1)+'. '+scene.text.trim().slice(0,80)})));
        }
      }
      script.addEventListener('input',()=>{
        ++version;
        update();
        say(msg,'');
      });
      input.addEventListener('change',()=>{++version;say(msg,'');});
      ui.onRestore(()=>{++version;original=null;input.value='';update();});
      outline.addEventListener('change',()=>{
        if (!outline.value) return;
        const scene = scenes[Number(outline.value)];
        script.focus();
        script.setSelectionRange(scene.start,scene.start + scene.text.length);
        outline.value='';
      });
      const open = button('Open selected file',async()=>{
        const file = input.files[0];
        if (!file || !file.size || file.size>1048576) return say(msg,'Choose a nonempty text file up to 1 MiB.',true);
        const turn = ++version;
        try {
          const bytes = await file.arrayBuffer();
          if (turn!==version || !alive()) return;
          const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\r\n?/g,'\n');
          if (text.includes('\u0000') || !text.trim() || text.length>300000) throw Error();
          script.value = text;
          original = {file,text};
          update();
          say(msg,'Opened the file. The original on your device stays unchanged.');
        } catch {
          if (turn===version && alive()) say(msg,'Use UTF-8 text with 1 to 300,000 characters.',true);
        }
      },true);
      const sample = ui.example({screenplay:'INT. POTTERY STUDIO - DAWN\n\nA mug sits on the wheel.\n\nRAE\nJust one more turn.\n\nEXT. MARKET - DAY\n\nA row of empty shelves.'});
      const save = button('Save Fountain',()=>{
        if (!script.value.trim()) return say(msg,'Write or open some text first.',true);
        const same = original && original.text===script.value;
        download('script.fountain',same ? original.file : script.value);
        say(msg,same ? 'Prepared an unchanged copy of your original file.' : 'Prepared a UTF-8 copy with LF line endings.');
      });
      const outlineDraft = button('Make scene list',()=>{
        if (!scenes.length) return say(msg,'Add a scene heading such as EXT. MARKET - DAY.',true);
        say(msg,'');
        ui.output('Scene outline',scenes.map((scene,i)=>(i+1)+'. '+scene.text.trim()).join('\n'),'scene-list.txt');
      },true);
      panel('Your screenplay',actions(sample),input.group,actions(open),counts,outline.group,script.group,
        actions(save,outlineDraft),msg,
        el('p',{class:'hint',text:'An unchanged file keeps its original bytes when saved directly. Typed, edited and reopened project text uses UTF-8 with LF line endings. Rebuild the scene list after editing.'}));
      update();
    }
  });
})();
