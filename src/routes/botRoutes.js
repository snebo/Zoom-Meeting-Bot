import { Router } from 'express';
import fs, { writeFileSync } from 'fs'; // import fs to read toml files
import path, { join } from 'path'; // import path to join paths
import toml from 'toml'; // import toml to parse toml files
import { fileURLToPath } from 'url';
import { registry } from '../registry.js'; // import registry to save meeting data
const router = Router();

// get __dirnaem functionality
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CONFIG_PATH = join(__dirname, '../../config.toml'); // path to toml file

// create limiter using rateLimit
import rateLimit from 'express-rate-limit';
import { default as tomlify } from 'tomlify';
import { joinZoomMeeting } from '../services/botServices.js';
import { getRefreshToken, getZakToken } from '../services/utils.js';
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15min window
    max: 5, // limit each ip to 30 requests per window
    message: 'Too many requests. Please try again later.',
    standardHeaders: true,
    legacyHeaders: false
});


// example route
router.get('/example', (req, res) => {
    res.json({ message: 'This is an example route' });
});

// join a meeting
router.post('/join-meeting', limiter, async (req, res) => {
    const unique_container_name = `QlipBot-${Date.now()}`;
    try { // start the container
        console.log(`starting container (${unique_container_name})...`)

        // get request values
        const { display_name, join_url, meeting_id, meeting_password, refresh_token } = req.body;

        if (!display_name || !join_url) {
            return res.status(400).json({ error: "Missing critical parameters for creating bot instance" });
        }

        const config = toml.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
        if (display_name) config['display-name'] = display_name;
        if (join_url) config['join-url'] = join_url;
        if (meeting_id) config['meeting-id'] = meeting_id;
        if (meeting_password) config['password'] = meeting_password;
        config.RawAudio['file'] = `${unique_container_name}_audio_rec.pcm`;

        // authentcate user
        if (refresh_token) {
            const tokens = await getRefreshToken(refresh_token);
            const zac_token = await getZakToken(tokens.access_token);

            if (!(zac_token === '')) {
                config['zak'] = zac_token;
            }
        }

        // save registry data
        console.log("saving initial instance")
        registry.save({
            name: unique_container_name,
            "request_made_at": new Date().toISOString(),
            "config": {
                display_name: display_name,
                join_url: join_url,
                meeting_id: meeting_id,
                password: meeting_password,
            },
            "meeting": {
                status: 'connecting', // connecting, connected, ended, failed
                start_time: null,
                end_time: null,
            },
            "file_name": `${unique_container_name}_audio_rec.pcm`,
        })
        console.log("metadata = ", registry.get(unique_container_name))

        console.log('config:', config)

        writeFileSync(CONFIG_PATH, tomlify(config, { space: 2 }));

        const containerInfo = await joinZoomMeeting(unique_container_name);

        res.json(registry.get(unique_container_name)); // return the meeting metadata

        // save meeting metadata
        registry.update(unique_container_name, containerInfo); // update with container metadata
    }
    catch (err) {
        console.error(err);
        registry.update(unique_container_name, { status: 'failed' });
        res.status(500).json({ error: `Failed to start Bot. error ${err}` });
    }
})

router.get('/meetings/:name', (req, res) => {
    const meeting_name = req.query.name;
    const info = registry.get(meeting_name);
    if (!info) {
        return res.json({ message: 'meeting not found' });
    }
    return res.json(info)
})

router.get('/meetings', (req, res) => {
    const meetings = registry.getAll();
    return res.json(meetings)
})


export default router;