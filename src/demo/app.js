import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { createMeetingTracker } from '../meeting-tracker.js';
import { SCENARIOS } from './scenarios.js';

const TRANSCRIBE_SECONDS = 3;
const MAX_MEETINGS = 500;

/** The script as the lines the real bot would print, each with its time. */
function scriptLines(scenario) {
    return [
        { at: 0, line: '⏳ connecting to the meeting' },
        ...scenario.joins.flatMap(({ at, id, name }) => [
            { at, line: `Participant ID: ${id}` },
            { at, line: `Participant name: ${name}` },
        ]),
        { at: scenario.endsAt, line: '✅ meeting ended' },
    ];
}

/**
 * Meeting state is worked out from the time elapsed whenever it is asked for,
 * so there are no timers or containers to manage.
 */
export function viewMeeting(record, now) {
    const { name, displayName, scenario, startedAt } = record;
    const elapsed = (now - startedAt) / 1000;
    const tracker = createMeetingTracker();
    const events = scriptLines(scenario).filter((event) => event.at <= elapsed);
    for (const { at, line } of events) tracker.read(line, new Date(startedAt + at * 1000));

    let transcriptStatus = 'waiting';
    if (elapsed >= scenario.endsAt) transcriptStatus = 'processing';
    if (elapsed >= scenario.endsAt + TRANSCRIBE_SECONDS) transcriptStatus = 'ready';

    return {
        name,
        simulated: true,
        config: { display_name: displayName },
        title: scenario.title,
        ...tracker.snapshot(),
        log: events,
        transcript_status: transcriptStatus,
        transcript:
            transcriptStatus === 'ready'
                ? scenario.transcript.map(([speaker, text]) => ({ speaker, text }))
                : null,
    };
}

export function createApp({ now = Date.now } = {}) {
    const meetings = new Map();
    const app = express();
    app.set('trust proxy', 1);
    app.use(cors());
    app.use(express.json({ limit: '2kb' }));

    app.get('/', (_req, res) =>
        res.json({ name: 'Zoom meeting bot', mode: 'demo', scenarios: '/api/demo/scenarios' }),
    );
    app.get('/healthz', (_req, res) => res.json({ ok: true, mode: 'demo' }));

    app.get('/api/demo/scenarios', (_req, res) =>
        res.json(
            SCENARIOS.map(({ id, title, description, joins }) => ({
                id,
                title,
                description,
                people: joins.length,
            })),
        ),
    );

    const joinLimit = rateLimit({
        windowMs: 60_000,
        limit: 20,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: 'Too many meetings started. Wait a minute and try again.' },
    });

    app.post('/api/join-meeting', joinLimit, (req, res) => {
        const { scenario_id: scenarioId, display_name: displayName } = req.body ?? {};
        const scenario = SCENARIOS.find((s) => s.id === scenarioId);
        if (!scenario) return res.status(400).json({ error: 'Pick one of the demo meetings.' });

        const record = {
            name: `QlipBot-${randomUUID()}`,
            displayName:
                (typeof displayName === 'string' && displayName.trim().slice(0, 40)) || 'Qlip bot',
            scenario,
            startedAt: now(),
        };
        meetings.set(record.name, record);
        // A Map keeps insertion order, so the first key is the oldest meeting.
        if (meetings.size > MAX_MEETINGS) meetings.delete(meetings.keys().next().value);

        res.status(201).json(viewMeeting(record, now()));
    });

    app.get('/api/meeting/:name', (req, res) => {
        const record = meetings.get(req.params.name);
        if (!record) return res.status(404).json({ error: 'Meeting not found. Start a new one.' });
        res.json(viewMeeting(record, now()));
    });

    app.use((error, _req, res, _next) => {
        const status = error.status ?? 500;
        res.status(status).json({ error: status < 500 ? 'Bad request' : 'Something broke' });
    });

    return app;
}
