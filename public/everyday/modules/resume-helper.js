// Resume Helper: collect a resume and a job description. The tailored resume output is reserved for a later pass.
// needs:
// stays: type
DarbyKit.tool({
    did: 'The resume and job description are in place.',
    minutes: 0,
    notes: [
        ['What this page does now', 'Paste a resume or choose a plain-text file, then paste the job description. The output area is reserved for the tailored resume.'],
        ['What it does not do yet', 'This preview does not rewrite the resume and does not send the text to an AI service. The resume and job description stay in this tab.'],
        ['Which files', 'Plain text works now: pasted text, .txt and .md files. PDF and Word files will be supported later.'],
    ],
    mount: function (root, kit) {
        const el = kit.el;
        const resume = kit.control({ type: 'area', lines: 10, placeholder: 'Paste the resume here' }, 'resume');
        const job = kit.control({ type: 'area', lines: 8, placeholder: 'Paste the job description here' }, 'job');
        const fileNote = kit.el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const note = kit.el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
        const output = el('textarea', {
            id: 'resume-output',
            rows: 10,
            readonly: true,
            'aria-label': 'Optimized resume',
            placeholder: 'The AI-optimized resume will appear here.',
        });
        const file = el('input', {
            type: 'file',
            id: 'resume-file',
            accept: '.txt,.md,.text,text/plain,text/markdown,.pdf,.doc,.docx,application/pdf',
            'aria-label': 'Choose a resume file',
            on: { change: async function () {
                const chosen = file.files[0];
                file.value = '';
                if (!chosen) return;
                if (/\.(pdf|docx?)$/i.test(chosen.name)) {
                    kit.say(fileNote, chosen.name + ' is not plain text. Paste the resume, or choose a .txt or .md file. PDF and Word files will be supported later.', true);
                    return;
                }
                if (!/\.(txt|md|text)$/i.test(chosen.name) && chosen.type && !/^text\//.test(chosen.type)) {
                    kit.say(fileNote, chosen.name + ' is not plain text. Paste the resume, or choose a .txt or .md file.', true);
                    return;
                }
                try {
                    const text = await chosen.text();
                    if (!text.trim()) {
                        kit.say(fileNote, chosen.name + ' has no words in it.', true);
                        return;
                    }
                    resume.write(text);
                    kit.say(fileNote, 'Loaded ' + chosen.name + '. Edit the text if you need to.');
                } catch (e) {
                    kit.say(fileNote, chosen.name + ' could not be read.', true);
                }
            } },
        });
        const review = kit.btn('Prepare my resume', function () {
            const resumeText = resume.read();
            const jobText = job.read();
            if (!resumeText) {
                resume.node.focus();
                kit.say(note, 'Paste a resume or choose a text file first.', true);
                return;
            }
            if (!jobText) {
                job.node.focus();
                kit.say(note, 'Paste the job description first.', true);
                return;
            }
            kit.say(note, '');
            output.value = 'Resume optimization is coming soon. Your resume and job description stay in this tab.';
            kit.finish();
            output.scrollIntoView({ block: 'start' });
        });
        kit.panel('Your resume', [
            el('div', { class: 'field' }, [
                el('label', { for: 'resume-file', text: 'Choose a resume file' }),
                file,
                el('p', { class: 'hint', text: 'Plain text works now: .txt or .md. You can also paste the resume below.' }),
            ]),
            fileNote,
            el('div', { class: 'field' }, [
                el('label', { for: 'resume', text: 'Resume text' }),
                resume.node,
            ]),
        ]);
        kit.panel('The job', [
            el('div', { class: 'field' }, [
                el('label', { for: 'job', text: 'Job description' }),
                job.node,
                el('p', { class: 'hint', text: 'Paste the posting you want this resume to match.' }),
            ]),
            el('div', { class: 'actions' }, [review]),
            note,
        ]);
        kit.panel('Your tailored resume', [
            el('p', { class: 'hint', text: 'Coming soon. This area will hold the AI-optimized resume for the job above.' }),
            output,
        ], { id: 'result' });
    },
});
