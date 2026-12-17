// Phone Call Helper: the short script and checklist for a call you have been putting off.
// needs:
// stays: type
DarbyKit.form({
    ask: 'Which call have you been putting off?',
    go: 'Write my script',
    did: 'Your call script is ready.',
    minutes: 0,
    file: 'call-script',
    fields: [
        { id: 'who', label: 'Who are you calling?', need: true, placeholder: 'The dentist, the insurance company, the landlord' },
        { id: 'number', label: 'Their number, if you have it' },
        { id: 'want', label: 'Finish this sentence: "I am calling because..."', type: 'area', lines: 2, need: true },
        { id: 'have', label: 'Numbers and facts to have in front of you, one per line', type: 'list', hint: 'Use reminders, such as “find invoice,” instead of account details.' },
        { id: 'fine', label: 'What result would be good enough?' },
        { id: 'name', label: 'Your name', need: true, desk: 'name' },
    ],
    sample: { who: 'The dentist', number: '555 0142', want: 'I need to move my cleaning on the 14th to the week after', have: ['My date of birth', 'The current appointment: November 14 at 9:00'], fine: 'Any morning the following week', name: 'Dana Reyes' },
    write: function (v, H) {
        const want = v.want.replace(/^i am calling because\s*/i, '').replace(/[.]+$/, '');
        return H.lines(
            'CALL: ' + v.who + (v.number ? '   ' + v.number : ''), '',
            'BEFORE YOU DIAL',
            v.have.map(function (x) { return '[ ] ' + x; }),
            '[ ] A pen, and a place to write down the name of the person you speak to',
            '[ ] Ten minutes when nobody needs you', '',
            'SAY THIS FIRST',
            '"Hello, my name is ' + v.name + '. I am calling because ' + want.charAt(0).toLowerCase() + want.slice(1) + '."', '',
            'IF THEY ASK FOR DETAILS',
            'Read from the list above. It is fine to say: "Give me a moment while I find that."', '',
            'IF THE ANSWER IS NO',
            '"I understand. What can you do for me today?"',
            'Then: "Is there someone else I can speak with about this?"', '',
            v.fine ? 'GOOD ENOUGH' : null, v.fine ? H.stop(H.cap(v.fine)) : null, v.fine ? '' : null,
            'BEFORE YOU HANG UP',
            '"Can I have your name, and is there a reference number for this call?"',
            'Name: ______________________   Reference: ______________________', '',
            'AFTERWARDS',
            'Write one line about what was agreed, and the date.'
        );
    },
    notes: [
        ['Why a script helps', 'A call is easier to start when the first sentence is already written. This page writes that sentence from your own words, and lists what to have in front of you.'],
        ['What it does not do', 'It does not place the call and it does not keep the number. Print the script or keep it on the screen while you dial.'],
    ],
});
