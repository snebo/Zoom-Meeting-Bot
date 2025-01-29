const fs = require('fs');
const path = require('path')
const express = require('express')
const tomlify = require('tomlify'); // converting json to toml
const toml = require('toml'); // for reading a toml file
const { exec } = require('child_process'); // starting a child process -docker-
const WebSocket = require('ws')
const ZoomDataCollector = require('./src/js/zoom-data-collector');


const CONFIG_PATH = path.join(__dirname, 'config.toml') // path to config file
const DATA_DIR = path.join(__dirname, 'meeting-data')

class ZoomBotManager {
    constructor() {
        this.app = express();
        this.wsServer = null;
        this.activeCollectors = new Map();
        this.setupExpress();
        this.setupWebSocket();
    }
    setupExpress() {
        this.app.use(express.json());

        // change config file for each instance
        this.app.get('/config', this.handleGetConfig.bind(this));
        this.app.post('/config', this.handlePostConfig.bind(this));

        // meeting informationn endpoints
        this.app.get('/meeting/:meetingId/data', this.handleGetMeetingData.bind(this));
        this.app.get('/meetings/active', this.handleGetActiveMeetings.bind(this));
    }
    setupWebSocket() {
        // WebSocket server to receive data from the bot
        this.wsServer = new WebSocket.Server({ port: 5001 });
        this.wsServer.on('connection', this.handleWebSocketConnection.bind(this));
    }
    handleGetConfig(req, res) {
        try {
            // to read the toml file and convert to json
            const config = fs.readFileSync(CONFIG_PATH, 'utf-8');
            const formatted_config = toml.parse(config)
            delete formatted_config['client-id']
            delete formatted_config['client-secret']
            delete formatted_config['caption-output-path']
            delete formatted_config['participant-output-path']
            res.json(formatted_config);
        } catch (err) {
            console.error(err);
            res.status(500).json({ error: "Unable to read config file" });
        }
    }
    async handlePostConfig(req, res) {
        const { display_name, join_url, meeting_id, meeting_password } = req.body; // get req body params
        if (!display_name || !join_url) {
            return res.status(400).json({ error: "Missing critical parameters for creating bot instance" });
        }
        try {
            const config = toml.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
            console.log("Current config before modification:", config);

            if (display_name) config['display-name'] = display_name;
            if (join_url) config['join-url'] = join_url;
            if (meeting_id) config['meeting-id'] = meeting_id;
            if (meeting_password) config['password'] = meeting_password;

            fs.writeFileSync(CONFIG_PATH, tomlify(config, { space: 2 }));
            console.log("Updated config:", config);

            // Ensure a new collector is created
            console.log("Creating data collector for:", join_url || meeting_id);
            const collector = await this.createDataCollector(join_url || meeting_id);
            this.activeCollectors.set(join_url || meeting_id, collector);
            console.log("Collector created successfully");

            // Restart the container
            console.log("Restarting container...");
            await this.restartContainer();

            res.json({
                message: "Bot configured and data collection started",
                meetingId: meeting_id || join_url,
                collectorStatus: collector.status
            });
        } catch (error) {
            console.error('Configuration error:', error);
            res.status(500).json({ error: error.message });
        }
    }
    async createDataCollector(meetingId) {
        return {
            meetingId,
            status: 'active',
            startTime: new Date(),
            data: {
                participants: new Map(),
                captions: [],
                events: []
            },
            metrics: {
                participantCount: 0,
                captionCount: 0,
                eventCount: 0
            }
        };
    }
    handleWebSocketConnection(ws) {
        ws.on('message', async (message) => {
            try {
                const data = JSON.parse(message);
                const collector = this.activeCollectors.get(data.meetingId);
                if (collector) {
                    await this.processIncomingData(collector, data);
                    await this.saveDataToStorage(collector)

                    // Check if the meeting ended and shut down the bot
                    if (data.type === "event" && data.eventType === "meeting-ended") {
                        console.log(`Meeting ${data.meetingId} ended. Stopping bot...`);
                        await this.stopBot();
                        this.activeCollectors.delete(data.meetingId);
                    }
                }

            } catch (err) {
                console.error('Error processing WebSocket message:', error);
            }
        })
    }
    async handleGetMeetingData(req, res) {
        const { meetingId } = req.params;
        const collector = this.activeCollectors.get(meetingId);

        if (!collector) {
            return res.status(404).json({ error: "Meeting not found" });
        }

        res.json({
            meetingId,
            status: collector.status,
            metrics: collector.metrics,
            participants: Array.from(collector.data.participants.values()),
            recentCaptions: collector.data.captions.slice(-100), // Last 100 captions
            recentEvents: collector.data.events.slice(-100) // Last 100 events
        });
    }

    // New function to handle getting active meetings
    async handleGetActiveMeetings(req, res) {
        try {
            // Create a summary of all active meetings
            const activeMeetings = Array.from(this.activeCollectors.entries()).map(([meetingId, collector]) => {
                // Calculate meeting duration
                const duration = Date.now() - collector.startTime;
                const durationInMinutes = Math.floor(duration / (1000 * 60));

                // Get participant statistics
                const activeParticipants = Array.from(collector.data.participants.values())
                    .filter(p => !p.leaveTime).length;

                // Create meeting summary
                return {
                    meetingId,
                    status: collector.status,
                    startTime: collector.startTime,
                    durationMinutes: durationInMinutes,
                    metrics: {
                        totalParticipants: collector.metrics.participantCount,
                        activeParticipants,
                        totalCaptions: collector.metrics.captionCount,
                        totalEvents: collector.metrics.eventCount
                    },
                    lastUpdated: collector.data.events.length > 0
                        ? collector.data.events[collector.data.events.length - 1].timestamp
                        : collector.startTime
                };
            });

            // Sort meetings by start time (most recent first)
            activeMeetings.sort((a, b) => b.startTime - a.startTime);

            // Return the summary with additional metadata
            res.json({
                totalMeetings: activeMeetings.length,
                timestamp: new Date(),
                meetings: activeMeetings
            });
        } catch (error) {
            console.error('Error getting active meetings:', error);
            res.status(500).json({
                error: "Failed to retrieve active meetings",
                details: error.message
            });
        }
    }
    async stopBot() {
        console.log("Stopping the bot container...");

        return new Promise((resolve, reject) => {
            exec("docker compose down", (error, stdout, stderr) => {
                if (error) {
                    console.error("Error stopping container:", stderr);
                    return reject(new Error(`Failed to stop container: ${stderr}`));
                }
                console.log("Bot container stopped successfully.");
                resolve("Container stopped.");
            });
        });
    }
    async processIncomingData(collector, data) {
        switch (data.type) {
            case 'participant':
                this.updateParticipantData(collector, data);
                break;
            case 'caption':
                this.updateCaptionData(collector, data);
                break;
            case 'event':
                this.updateEventData(collector, data);
                break;
        }
    }
    updateParticipantData(collector, data) {
        const { participantId, action, details } = data;
        const participants = collector.data.participants;

        if (action === 'join') {
            participants.set(participantId, {
                ...details,
                joinTime: new Date(),
                events: []
            });
        } else if (action === 'leave') {
            const participant = participants.get(participantId);
            if (participant) {
                participant.leaveTime = new Date();
            }
        }

        collector.metrics.participantCount = participants.size;
    }
    updateCaptionData(collector, data) {
        const { timestamp, speakerId, content, language } = data;

        // Create a structured caption object
        const captionEntry = {
            timestamp: new Date(timestamp),
            speakerId,
            speakerName: collector.data.participants.get(speakerId)?.name || 'Unknown',
            content,
            language: language || 'en',
            meetingTime: Date.now() - collector.startTime // Time since meeting started
        };

        // Add caption to the collection
        collector.data.captions.push(captionEntry);

        // Update metrics
        collector.metrics.captionCount = collector.data.captions.length;

        // Optional: Keep only last N captions in memory to prevent excessive memory usage
        const MAX_CAPTIONS_IN_MEMORY = 1000;
        if (collector.data.captions.length > MAX_CAPTIONS_IN_MEMORY) {
            collector.data.captions = collector.data.captions.slice(-MAX_CAPTIONS_IN_MEMORY);
        }
    }

    // New function to handle event updates
    updateEventData(collector, data) {
        const { timestamp, eventType, details, participantId } = data;

        // Create a structured event object
        const eventEntry = {
            timestamp: new Date(timestamp),
            eventType,
            details,
            participantId,
            participantName: collector.data.participants.get(participantId)?.name || 'Unknown'
        };

        // Add event to the collection
        collector.data.events.push(eventEntry);

        // Update metrics
        collector.metrics.eventCount = collector.data.events.length;

        // If this event is participant-specific, add it to their history
        if (participantId) {
            const participant = collector.data.participants.get(participantId);
            if (participant) {
                participant.events = participant.events || [];
                participant.events.push(eventEntry);
            }
        }

        // Optional: Keep only last N events in memory
        const MAX_EVENTS_IN_MEMORY = 1000;
        if (collector.data.events.length > MAX_EVENTS_IN_MEMORY) {
            collector.data.events = collector.data.events.slice(-MAX_EVENTS_IN_MEMORY);
        }
    }

    async saveDataToStorage(collector) {
        const meetingPath = path.join(DATA_DIR, collector.meetingId);

        if (!fs.existsSync(meetingPath)) {
            fs.mkdirSync(meetingPath, { recursive: true });
        }

        // Save current state
        const dataToSave = {
            participants: Array.from(collector.data.participants.entries()),
            captions: collector.data.captions,
            events: collector.data.events,
            metrics: collector.metrics,
            lastUpdated: new Date()
        };

        await fs.promises.writeFile(
            path.join(meetingPath, 'meeting_data.json'),
            JSON.stringify(dataToSave, null, 2)
        );
    }

    async handleGetMeetingData(req, res) {
        const { meetingId } = req.params;
        const collector = this.activeCollectors.get(meetingId);

        if (!collector) {
            return res.status(404).json({ error: "Meeting not found" });
        }

        res.json({
            meetingId,
            status: collector.status,
            metrics: collector.metrics,
            participants: Array.from(collector.data.participants.values()),
            recentCaptions: collector.data.captions.slice(-100), // Last 100 captions
            recentEvents: collector.data.events.slice(-100) // Last 100 events
        });
    }
    async restartContainer() {
        console.log("Stopping, removing, and restarting container ...");

        return new Promise((resolve, reject) => {
            // Stop and remove the container forcefully
            exec("docker compose down", (error, stdout, stderr) => {
                if (error) {
                    console.error("Error stopping container:", stderr);
                    return reject(new Error(`Failed to stop container: ${stderr}`));
                }

                console.log("Container stopped successfully.");

                // Rebuild and restart the container
                exec("docker compose up --build -d", (error, stdout, stderr) => {
                    if (error) {
                        console.error("Container restart error:", stderr);
                        return reject(new Error(`Failed to start container: ${stderr}`));
                    }

                    console.log("Container restarted successfully.");

                    // Confirm container is running
                    exec("docker ps --format '{{.Names}}: {{.Status}}'", (err, psStdout, psStderr) => {
                        if (err) {
                            console.error("Error checking running containers:", psStderr);
                            return reject(new Error(`Error checking running containers: ${psStderr}`));
                        }

                        console.log("Running containers:\n", psStdout);

                        // Check logs for errors
                        exec("docker compose logs --tail=20", (logErr, logStdout, logStderr) => {
                            if (logErr) {
                                console.error("Error fetching logs:", logStderr);
                                return reject(new Error(`Error fetching logs: ${logStderr}`));
                            }

                            if (logStdout.includes("ERROR") || logStdout.includes("failed")) {
                                console.error("Detected errors in container logs:", logStdout);
                                return reject(new Error("Container started but encountered errors."));
                            }

                            resolve("Container started successfully with no detected errors.");
                        });
                    });
                });
            });
        });
    };
}

const botManager = new ZoomBotManager();
const PORT = 5000;
botManager.app.listen(PORT, () => {
    console.log(`Zoom Bot Manager running at http://localhost:${PORT}`);
});

// const app = express()
// const dataCollector = new ZoomDataCollector()
// app.use(express.json()) // tells our server to return json

// // get the current config
// app.get('/config', (req, res) => {
//     try {
//         // to read the toml file and convert to json
//         const config = fs.readFileSync(CONFIG_PATH, 'utf-8');
//         const formatted_config = toml.parse(config)
//         delete formatted_config['client-id']
//         delete formatted_config['client-secret']
//         res.json(formatted_config);
//     } catch (err) {
//         console.error(err);
//         res.status(500).json({ error: "Unable to read config file" });
//     }
// });

// // update the config
// /** request body
//  * @display_name the name of the bot in the meeting (*required)
//  * @join_url zoom meeting invite link (*required)
//  * @meeting_id zoom meeting id (*optional)
//  * @meeting_password zoom meeting password (*optional, but required with meeting_id)
//  */
// app.post('/config', async (req, res) => {
//     const { display_name, join_url, meeting_id, meeting_password } = req.body; // get req body params
//     if (!display_name || !join_url) {
//         return res.status(400).json({ error: "Missing critical parameters for creating bot instance" });
//     }
//     try {
//         const config = toml.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')); // conert config to json
//         // set new parameters in the json
//         if (display_name) config['display-name'] = display_name;
//         if (join_url) config['join-url'] = join_url;
//         if (meeting_id) config['meeting-id'] = meeting_id;
//         if (meeting_password) config['password'] = meeting_password;

//         // write the new file
//         fs.writeFileSync(CONFIG_PATH, tomlify(config, { space: 2 }))

//         // initlize the data collector
//         await dataCollector.initialize({
//             meeting_id: meeting_id || config['join-url'],
//             meeting_password: meeting_password || '',
//             display_name: display_name
//         });

//         //hide keys that get returned
//         delete config['client-id']
//         delete config['client-secret']
//         res.json({ message: "Config updated", config });
//         // update docker
//         restartContainer();
//     } catch (err) {
//         console.error(err);
//         res.status(400).json({ error: "unable to update config file" })
//     }
// })


// //start the server
// app.listen(PORT, () => {
//     console.log(`web server running at http://localhost:${PORT}`)
// })

// //rebuild and restart docker container
// const restartContainer = () => {
//     console.log("Rebuilding and restarting container ...")
//     exec('docker compose up', (err, stdout, stderr) => {
//         if (err) {
//             console.error(`Error restarting container: ${err}`);
//             return;
//         }
//         console.log(stdout);
//     });
// };