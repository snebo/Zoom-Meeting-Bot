const express = require('express');
const router = express.Router();
const registry = require('../registry.js'); // import registry to save meeting data

// create limiter using rateLimit
const rateLimit = require('express-rate-limit');
const { joinZoomMeeting } = require('../services/botServices.js');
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
    try { // start the container
        //create a unique name for the container and log
        const unique_container_name = `QlipBot-${Date.now()}`;
        console.log(`starting container (${unique_container_name})...`)
        const meeting_metadata = await joinZoomMeeting(unique_container_name);

        // save meeting metadata
        registry.save(meeting_metadata)
        res.json(meeting_metadata)
    }
    catch {
        console.error(err);
        res.status(500).json({ error: `Failed to start Bot. error ${err}` });
    }
})

router.get('/meetings/:name', (req, res) => {
    const meeting_name = req.params.name;
    const info = registry.get(name);
    if (!info) {
        return res.status(400).json({ message: 'meeting not found' });
    }
    res.json(info)
})


module.exports = router;