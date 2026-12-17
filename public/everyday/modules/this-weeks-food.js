// This Week's Food: list the meals your household likes once, then get a week of dinners and one grocery list.
// needs:
// stays: keep
DarbyKit.tool({
    did: "This week's dinners and the grocery list are done.",
    minutes: 0,
    by: 'form',
    notes: [
        ['Set it once', 'You type your household\'s own meals one time and press Keep. The next time you open this tool in this tab, the list starts where you left off.'],
        ['The grocery list', 'It joins up what each chosen meal needs and counts anything needed twice. It does not know what is already in your kitchen, so cross off what you have.'],
        ['What it does not do', 'It suggests no recipes and it sends no reminders. The meals are yours. It only takes the deciding off your plate.'],
    ],
    mount: function (root, kit) {
        const el = kit.el, H = kit.H, Keep = DarbyKeep, def = this, KEY = 'this-weeks-food';
        const kept = Keep.get(KEY, null);
        const set = kit.fields([
            { id: 'meals', label: 'The meals your household likes', type: 'rows', start: 5, add: 'Add a meal', value: kept && kept.meals, cols: [
                { id: 'name', label: 'Meal', placeholder: 'Tacos' },
                { id: 'need', label: 'Ingredients, separated by commas', placeholder: 'tortillas, ground beef, cheese' },
            ] },
            { id: 'days', label: 'How many dinners this week?', type: 'pick', options: [['5', 'Five, Monday to Friday'], ['7', 'Seven']], value: kept ? String(kept.days) : '5' },
        ]);
        const status = el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        let next = kept ? kept.next || 0 : 0;
        const p = kit.panel('Your meals', [set.node, el('div', { class: 'actions' }, [kit.btn('Plan this week', plan)]), status]);
        if (kept) p.insertBefore(kit.keptNote(function () { Keep.erase(KEY); }), set.node);

        function plan() {
            const v = set.read();
            const meals = v.meals.filter(function (m) { return m.name; });
            if (!meals.length) { kit.say(status, 'Add at least one meal first.', true); return; }
            const n = Number(v.days);
            const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
            const chosen = [];
            for (let i = 0; i < n; i++) chosen.push(meals[(next + i) % meals.length]);
            const after = (next + n) % meals.length;
            const counts = Object.create(null), order = [];
            chosen.forEach(function (m) {
                String(m.need || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (item) {
                    const k = item.toLowerCase();
                    if (!counts[k]) { counts[k] = { name: item, n: 0 }; order.push(k); }
                    counts[k].n++;
                });
            });
            kit.say(status, meals.length < n ? 'You have fewer meals than dinners, so some repeat. Add more meals for more variety.' : '');
            const text = H.lines(
                "THIS WEEK'S DINNERS", chosen.map(function (m, i) { return names[i] + ': ' + m.name; }), '',
                'GROCERY LIST', order.length ? order.map(function (k) { return '[ ] ' + counts[k].name + (counts[k].n > 1 ? ' (for ' + counts[k].n + ' meals)' : ''); }) : 'Nothing was listed for these meals.'
            );
            const out = kit.paper(text, { title: 'This week', by: 'form', did: def.did, minutes: def.minutes, file: 'this-weeks-food' });
            kit.keepLine(out.panel, function () { next = after; return { meals: meals, days: n, next: after }; }, KEY);
            return text;
        }
    },
});
