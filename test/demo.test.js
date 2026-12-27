import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMeetingTracker } from '../src/meeting-tracker.js';
import { createApp } from '../src/demo/app.js';

test('tracker reads the two-line participant format the bot prints', () => {
    const tracker = createMeetingTracker();
    tracker.read('Participant ID: 7');
    assert.equal(tracker.read('Participant name: Ada'), 'joined');
    tracker.read('Participant ID: 7');
    assert.equal(tracker.read('Participant name: Ada'), null, 'listed once');
    assert.equal(tracker.read('✅ meeting ended'), 'ended');

    const { meeting, participants } = tracker.snapshot();
    assert.equal(meeting.status, 'ended');
    assert.equal(participants.total_count, 1);
});

test('a demo meeting fills up, ends, then gets a transcript', async (t) => {
    let clock = 1_000_000;
    const server = createApp({ now: () => clock }).listen(0);
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.address().port}`;
    const join = (body) =>
        fetch(`${base}/api/join-meeting`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });

    assert.equal((await join({ scenario_id: 'nope' })).status, 400);
    const { name, participants } = await (await join({ scenario_id: 'standup' })).json();
    assert.equal(participants.total_count, 0);

    const at = async (seconds) => {
        clock = 1_000_000 + seconds * 1000;
        return (await fetch(`${base}/api/meeting/${name}`)).json();
    };
    assert.equal((await at(6)).participants.total_count, 2);
    const ended = await at(21);
    assert.equal(ended.meeting.status, 'ended');
    assert.equal(ended.transcript, null);
    assert.equal((await at(24)).transcript.length, 6);
    assert.equal((await fetch(`${base}/api/meeting/unknown`)).status, 404);
});
