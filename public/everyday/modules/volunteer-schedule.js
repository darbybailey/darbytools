// Volunteer Schedule: names and dates in, a fair schedule out, with a reminder message for each person.
// needs: plan
// stays: keep
DarbyKit.form({
    ask: 'Who serves, and when?',
    go: 'Make the schedule',
    did: 'The schedule is made, with a message for each person.',
    minutes: 0,
    by: 'math',
    keep: true,
    file: 'volunteer-schedule',
    fields: [
        { id: 'role', label: 'What is the job?', need: true, placeholder: 'Greeters, nursery, coffee, sound desk' },
        { id: 'names', label: 'Everyone who serves, one name per line', type: 'list', need: true },
        { id: 'per', label: 'How many people are needed each time?', type: 'number', value: '2', min: 1, max: 20 },
        { id: 'start', label: 'The first date', type: 'date', need: true },
        { id: 'every', label: 'How often?', type: 'pick', options: [['7', 'Every week'], ['14', 'Every two weeks'], ['28', 'Every four weeks']] },
        { id: 'times', label: 'How many dates should the schedule cover?', type: 'number', value: '8', min: 1, max: 52 },
        { id: 'from', label: 'Your name', desk: 'name' },
    ],
    sample: { role: 'Greeters', names: ['Ana', 'Ben', 'Cy', 'Dee', 'Eli'], per: '2', start: '2026-11-15', every: '7', times: '6', from: 'Ruth' },
    write: function (v, H) {
        const first = H.day(v.start), n = Math.max(1, Math.min(52, Number(v.times) || 8)), per = Math.max(1, Number(v.per) || 1);
        const dates = [];
        for (let i = 0; i < n; i++) dates.push(H.addDays(first, i * Number(v.every)));
        const plan = DarbyPlan.rotation(v.names, n, per);
        const mine = Object.create(null);
        v.names.forEach(function (name) { mine[name] = []; });
        plan.forEach(function (people, i) { people.forEach(function (p) { mine[p].push(dates[i]); }); });
        const short = v.names.length < per ? 'There are fewer names than places, so every date is short-handed.' : null;
        return H.lines(
            v.role.toUpperCase(), short, '',
            plan.map(function (people, i) { return H.date(dates[i]) + ': ' + H.join(people); }), '',
            "EACH PERSON'S DATES",
            v.names.map(function (name) { return name + ': ' + (mine[name].length ? mine[name].map(function (d) { return H.date(d, true); }).join(', ') : 'no dates this round'); }), '',
            'A MESSAGE FOR EACH PERSON',
            v.names.filter(function (name) { return mine[name].length; }).map(function (name) {
                return 'Hi ' + name + ', here are your dates for ' + v.role.toLowerCase() + ': ' + H.join(mine[name].map(function (d) { return H.date(d); })) +
                    '. If you cannot make one, swap with someone on the list and let me know. Thank you!' + (v.from ? ' ' + v.from : '') + '\n';
            })
        ).trim();
    },
    notes: [
        ['How it shares the dates', 'Whoever has served least goes next. Among people who have served the same number of times, whoever served longest ago goes first. Nobody is asked twice running while someone else is waiting.'],
        ['Set it once', 'Press Keep under the schedule and the names stay in this tab. For another month, change the first date and press the button again.'],
        ['You send the messages', 'Each person gets their own short message with their dates. Copy each one into a text or an email. This page sends nothing.'],
    ],
});
