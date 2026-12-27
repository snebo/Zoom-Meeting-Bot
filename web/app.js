const API = window.API_URL;
const $ = (id) => document.getElementById(id);
let timer;
let run = 0; // bumps when a new meeting starts, so late replies are ignored
let current;
const shown = new Set();

// Everything from the server is added as text, never as HTML.
function el(tag, text, attrs = {}) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    Object.assign(node, attrs);
    return node;
}

function showError(message) {
    $('error').textContent = message;
    $('error').hidden = !message;
}

async function api(path, options) {
    let response;
    try {
        response = await fetch(API + path, options);
    } catch {
        throw new Error('Could not reach the server. Try again in a minute.');
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || `The server answered ${response.status}.`);
    return body;
}

async function loadMeetings() {
    if (!API) {
        $('meetings').replaceChildren(el('p', 'The demo server is not connected yet. Check back soon.', { className: 'muted' }));
        return;
    }
    const slow = setTimeout(() => {
        const note = $('loading');
        if (note) note.textContent = 'Waking the server. This can take up to a minute.';
    }, 4000);
    try {
        const list = await api('/api/demo/scenarios');
        $('meetings').replaceChildren(
            ...list.map((meeting, i) => {
                const label = el('label', undefined, { className: 'choice' });
                const radio = el('input', undefined, {
                    type: 'radio', name: 'meeting', value: meeting.id, checked: i === 0,
                });
                const text = el('span');
                text.append(el('b', meeting.title), el('span', meeting.description));
                label.append(radio, text);
                return label;
            }),
        );
        $('send').disabled = false;
    } catch (error) {
        $('meetings').replaceChildren();
        showError(`${error.message} Reload the page to retry.`);
    } finally {
        clearTimeout(slow);
    }
}

const seconds = (from, to) => Math.max(0, Math.round((new Date(to) - new Date(from)) / 1000));
const initials = (name) => name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();

function render(meeting) {
    current = meeting;
    const { status, start_time: start } = meeting.meeting;
    const ended = status === 'ended';
    const label = {
        connecting: 'Connecting to the meeting',
        connected: 'In the meeting, recording',
        ended: meeting.transcript ? 'Meeting ended' : 'Meeting ended, transcribing',
    }[status];
    if ($('status').textContent !== label) $('status').textContent = label;
    $('status').className = status === 'connected' ? 'live' : '';
    $('roomTitle').textContent = meeting.title;

    for (const person of meeting.participants.list) {
        if (shown.has(person.id)) continue;
        shown.add(person.id);
        const tile = el('li');
        tile.append(el('b', initials(person.name)), el('span', person.name));
        $('tiles').append(tile);
    }
    $('log').replaceChildren(...meeting.log.map((entry) => el('li', entry.line)));

    if (!ended || !meeting.transcript) return false;

    $('attendance').replaceChildren(
        ...meeting.participants.list.map((person) => {
            const row = el('tr');
            row.append(el('td', person.name), el('td', `${seconds(start, person.joined_at)} seconds`));
            return row;
        }),
    );
    $('transcript').replaceChildren(
        ...meeting.transcript.flatMap((line) => [el('dt', line.speaker), el('dd', line.text)]),
    );
    $('minutes').hidden = false;
    return true;
}

async function poll(name, mine) {
    try {
        const meeting = await api(`/api/meeting/${encodeURIComponent(name)}`);
        if (mine !== run) return;
        showError('');
        if (render(meeting)) return void ($('send').disabled = false);
        timer = setTimeout(() => poll(name, mine), 1000);
    } catch (error) {
        if (mine !== run) return;
        showError(error.message);
        $('status').textContent = 'Stopped';
        $('status').className = '';
        $('send').disabled = false;
    }
}

$('join').addEventListener('submit', async (event) => {
    event.preventDefault();
    clearTimeout(timer);
    const mine = ++run;
    showError('');
    $('send').disabled = true;
    try {
        const meeting = await api('/api/join-meeting', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                scenario_id: new FormData(event.target).get('meeting'),
                display_name: $('botName').value,
            }),
        });
        shown.clear();
        $('tiles').replaceChildren();
        $('minutes').hidden = true;
        $('room').hidden = false;
        render(meeting);
        $('room').scrollIntoView({ behavior: 'smooth', block: 'start' });
        poll(meeting.name, mine);
    } catch (error) {
        showError(error.message);
        $('send').disabled = false;
    }
});

$('download').addEventListener('click', () => {
    const { title, participants, transcript, config } = current;
    const text = [
        `${title} (simulated meeting, recorded by ${config.display_name})`,
        '',
        'Who came:',
        ...participants.list.map((p) => `- ${p.name}`),
        '',
        'Transcript:',
        ...transcript.map((line) => `${line.speaker}: ${line.text}`),
    ].join('\n');
    const link = el('a', undefined, {
        href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })),
        download: 'meeting-record.txt',
    });
    link.click();
    URL.revokeObjectURL(link.href);
});

loadMeetings();
