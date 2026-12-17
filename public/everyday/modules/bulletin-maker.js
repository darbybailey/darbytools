// Bulletin Maker: type the announcements once, get a bulletin to print and a version to read aloud.
// needs:
// stays: type
(function () {
    function spoken(v, H) {
        const items = v.items.filter(function (i) { return i.title; });
        return H.lines(
            'Good morning, and welcome to ' + v.group + '.',
            items.length ? 'Here are this week\'s announcements.' : 'There are no announcements this week.', '',
            items.map(function (i) { return H.stop(i.title) + (i.when ? ' ' + H.stop(H.cap(i.when)) : '') + (i.details ? ' ' + H.stop(H.cap(i.details)) : '') + '\n'; }),
            items.length ? 'Those are the announcements. ' + (v.contact ? 'If you have a question, ' + H.stop(v.contact.charAt(0).toLowerCase() + v.contact.slice(1)) : 'Thank you.') : null
        ).trim();
    }
    DarbyKit.form({
        ask: 'This week',
        go: 'Make the bulletin',
        did: 'The bulletin is made.',
        keep: ['welcome', 'order'], keepWord: 'Keep the welcome and order of service in this tab',
        minutes: 0,
        by: 'form',
        speak: true,
        file: 'bulletin',
        fields: [
            { id: 'group', label: 'The name of your church or group', need: true, desk: 'org' },
            { id: 'date', label: 'The date on the bulletin', type: 'date', need: true },
            { id: 'welcome', label: 'A line of welcome', value: 'Welcome. We are glad you are here.' },
            { id: 'order', label: 'The order of service, one line each', type: 'list', hint: 'Leave it empty if the bulletin is only announcements.' },
            { id: 'items', label: 'Announcements', type: 'rows', start: 2, add: 'Add an announcement', cols: [
                { id: 'title', label: 'What' }, { id: 'when', label: 'When and where' }, { id: 'details', label: 'One more sentence', type: 'area', lines: 2 },
            ] },
            { id: 'contact', label: 'Who to ask, and how to reach them', placeholder: 'Call the office at 555 0100', desk: 'reach' },
        ],
        sample: { group: 'Grace Chapel', date: '2026-11-15', welcome: 'Welcome. We are glad you are here.', order: ['Gathering song', 'Prayer', 'Reading: Psalm 23', 'Message', 'Closing song'],
            items: [{ title: 'Food pantry', when: 'Saturday at 9:00 in the hall', details: 'We need four more people to pack boxes' }, { title: 'Choir practice', when: 'Wednesday at 7:00', details: '' }], contact: 'Call the office at 555 0100' },
        write: function (v, H) {
            const items = v.items.filter(function (i) { return i.title; });
            return H.lines(
                v.group.toUpperCase(), H.date(H.day(v.date)), '', v.welcome || null, v.welcome ? '' : null,
                v.order.length ? 'ORDER OF SERVICE' : null, v.order, v.order.length ? '' : null,
                items.length ? 'ANNOUNCEMENTS' : null,
                items.map(function (i) { return i.title + (i.when ? ' (' + i.when + ')' : '') + (i.details ? '\n' + H.stop(H.cap(i.details)) : '') + '\n'; }),
                v.contact || null
            ).trim();
        },
        after: function (v, out, kit) {
            let printed = out.text(), readAloud = spoken(v, kit.H);
            let reading = false;
            const flip = kit.btn('Show the read-aloud version', function () {
                if (reading) readAloud = out.text(); else printed = out.text();
                reading = !reading;
                out.set(reading ? readAloud : printed);
                flip.textContent = reading ? 'Show the printed version' : 'Show the read-aloud version';
            }, true);
            out.panel.appendChild(kit.el('div', { class: 'actions' }, [flip]));
        },
        notes: [
            ['Two versions from one typing', 'The printed version is laid out for a page. The read-aloud version turns the same announcements into sentences for whoever stands up and reads them.'],
            ['Printing', 'Print gives you the bulletin on its own page, without the rest of this screen. Use your printer\'s own settings for two-sided or folded pages.'],
        ],
    });
})();
