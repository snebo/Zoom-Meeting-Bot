import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import routes from '../routes/botRoutes.js';

/** These routes start containers and hold meeting passwords, so they need a key. */
function requireApiKey(key) {
    const expected = Buffer.from(key);
    return (req, res, next) => {
        const given = Buffer.from(req.get('x-api-key') ?? '');
        if (given.length === expected.length && timingSafeEqual(given, expected)) return next();
        res.status(401).json({ error: 'Missing or wrong x-api-key header' });
    };
}

export function createApp({ apiKey = process.env.API_KEY } = {}) {
    if (!apiKey) throw new Error('APP_MODE=live needs API_KEY to be set');

    const app = express();
    app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']);
    app.use(cors());
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.get('/', (_req, res) => res.send('Welcome to the Qlip Recording API!'));
    app.use('/api', requireApiKey(apiKey), routes);
    app.use((err, _req, res, _next) => {
        console.error(err.message);
        res.status(500).send('Something broke!');
    });
    return app;
}
