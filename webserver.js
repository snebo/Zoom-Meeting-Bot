const fs = require('fs');
const path = require('path')
const express = require('express')
const tomlify = require('tomlify'); // converting json to toml
const toml = require('toml'); // for reading a toml file
const { spawn } = require('child_process') // stream docker log to console
const WebSocket = require('ws')
const Docker = require('dockerode');
const docker = new Docker()

const CONFIG_PATH = path.join(__dirname, 'config.toml') // path to config file
const DATA_DIR = path.join(__dirname, 'meeting-data')

class ZoomBotManager {
    constructor() {
        this.app = express();
        this.wsServer = null;
        this.activeCollectors = new Map();
        this.meetingInfo = {};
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
            const config = toml.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')); // conert config to json
            // set new parameters in the 
            console.log(config)
            if (display_name) config['display-name'] = display_name;
            if (join_url) config['join-url'] = join_url;
            if (meeting_id) config['meeting-id'] = meeting_id;
            if (meeting_password) config['password'] = meeting_password;

            // write the new file
            fs.writeFileSync(CONFIG_PATH, tomlify(config, { space: 2 }))

            // Start the Docker container with the new config
            const containerName = await this.restartContainer();

            // Create a new data collector for this meeting
            const collector = await this.createDataCollector(join_url || meeting_id, containerName);
            this.activeCollectors.set(join_url || meeting_id, collector);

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
    async createDataCollector(meetingId, containerName,) {
        return {
            meetingId,
            containerName,
            meetingParticipants: this.meetingInfo[containerName],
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
                console.log(this.meetingInfo)
                return {
                    meetingId,
                    collectorName: collector.containerName,
                    participantInfo: this.meetingInfo[collector.containerName],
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
        console.log("🔄 Restarting container with unique name...");

        return new Promise(async (resolve, reject) => {
            try {
                const instanceId = `instance_${Date.now()}`; // Unique name based on timestamp

                console.log(`🆕 Starting new container with ID: ${instanceId}`);

                // Ensure old containers don't conflict
                await this.cleanUpOldContainers();

                // Set the instance name dynamically using environment variables
                const dockerUp = spawn("docker", ["compose", "up", "-d"], {
                    env: { ...process.env, INSTANCE_ID: instanceId }
                });

                dockerUp.stdout.on("data", (data) => console.log(`docker compose up: ${data.toString().trim()}`));
                dockerUp.stderr.on("data", (data) => console.error(`docker compose up error: ${data.toString().trim()}`));

                dockerUp.on("close", async (code) => {
                    if (code !== 0) return reject(new Error(`Failed to start container with code: ${code}`));

                    console.log(`✅ Container '${instanceId}' started successfully!`);

                    // Start monitoring logs in the background
                    this.monitorContainerLogs(instanceId).catch(err => console.error("Log monitoring error:", err));

                    resolve(instanceId);
                });
            } catch (error) {
                reject(error);
            }
        });
    }

    async cleanUpOldContainers() {
        return new Promise((resolve, reject) => {
            console.log("🧹 Cleaning up old containers...");
            const dockerPs = spawn("docker", ["ps", "-q", "-f", "name=zoomsdk_"]);

            let containerIds = [];

            dockerPs.stdout.on("data", (data) => {
                containerIds = data.toString().trim().split("\n").filter(id => id);
            });

            dockerPs.on("close", async () => {
                if (containerIds.length === 0) return resolve(); // No old containers found

                console.log(`🛑 Stopping old containers: ${containerIds.join(", ")}`);

                const dockerStop = spawn("docker", ["rm", "-f", ...containerIds]);

                dockerStop.stdout.on("data", (data) => console.log(`docker rm: ${data.toString().trim()}`));
                dockerStop.stderr.on("data", (data) => console.error(`docker rm error: ${data.toString().trim()}`));

                dockerStop.on("close", (code) => {
                    if (code !== 0) return reject(new Error(`Error stopping old containers`));
                    console.log("✅ Old containers removed successfully.");
                    resolve();
                });
            });
        });
    }
    async restartDockerContainer() {
        return this.runDockerCommand("docker", ["compose", "up", "-d"], "Restarting container ...")
    }

    async checkRunningContainers() {
        return new Promise((resolve, reject) => {
            let containerName = "";

            console.log("Checking running containers BEFORE operation...");
            const dockerPs = spawn("docker", ["ps", "--format", "{{.Names}}"]);

            dockerPs.stdout.on("data", (psData) => {
                containerName = psData.toString().trim();
                console.log("Running containers:\n", containerName || "None");
            });

            dockerPs.stderr.on("data", (psError) => this.logError(psError, "Error checking running containers"));

            dockerPs.on("close", (psCode) => {
                if (psCode !== 0) return reject(new Error(`Error checking running containers with code: ${psCode}`));
                resolve(containerName);
            });
        });
    }
    async monitorContainerLogs(containerName) {
        return new Promise((resolve, reject) => {
            const loggedMessages = new Set();
            const dockerLogs = spawn("docker", ["compose", "logs", "-f"])

            dockerLogs.stdout.on("data", (logData) => {
                const logMessage = logData.toString().trim();
                // console.log("Container logs:\n", logMessage);

                if (logMessage.includes("⏳ Writing 640b to out/meeting-audio.pcm at 32000Hz")) {
                    if (!loggedMessages.has(logMessage)) {
                        // console.log("Detected message: Writing 640b to out/meeting-audio.pcm at 32000Hz");
                        // loggedMessages.add(logMessage);
                    }
                }

                if (logMessage.includes("✅ meeting ended")) {
                    console.log("Meeting ended detected. Stopping the container...");
                    this.stopDockerContainer(containerName);
                }

                const participantIdMatch = logMessage.match(/Participant ID: (\d+)/);
                const participantNameMatch = logMessage.match(/Participant name: (.+)/);
                if (participantIdMatch && participantNameMatch) {
                    const participantId = participantIdMatch[1];
                    const participantName = participantNameMatch[1];
                    console.log("Saving participant data...");
                    this.saveParticipantData(containerName, participantId, participantName);
                }

                if (logMessage.includes("ERROR") || logMessage.includes("failed")) {
                    console.error("Detected errors in container logs:", logMessage);
                    reject(new Error("Container started but encountered errors."));
                }
            });

            dockerLogs.stderr.on("data", (logError) => this.logError(logError, "Error fetching logs"));

            dockerLogs.on("close", (logCode) => {
                if (logCode !== 0) reject(new Error(`Error fetching logs with code: ${logCode}`));
                resolve();
            });
        })
    }

    async stopDockerContainer(containerName) {
        return new Promise((resolve, reject) => {
            console.log(`Stopping container: ${containerName}...`);
            const dockerStop = spawn("docker", ["compose", "down"]);

            dockerStop.stdout.on("data", (stopData) => console.log(`docker compose down: ${stopData.toString().trim()}`));

            dockerStop.stderr.on("data", (stopError) => this.logError(stopError, "docker compose down error"));

            dockerStop.on("close", async (stopCode) => {
                if (stopCode !== 0) {
                    console.error(`Failed to stop container with code: ${stopCode}`);
                    return reject(new Error(`Failed to stop container with code: ${stopCode}`));
                }

                console.log("Container stop confirmed. Checking if it fully stopped...");

                setTimeout(async () => {
                    const runningContainers = await this.checkRunningContainers();
                    if (runningContainers.includes(containerName)) {
                        console.warn(`WARNING: ${containerName} is still running after stopping. Retrying...`);
                        return this.stopDockerContainer(containerName);
                    }
                    // remove from active containers
                    this.deleteCollector(containerName)
                    resolve();
                }, 2000); // Give Docker time to process stop request
            });
        });
    }

    runDockerCommand(cmd, args, logMessage) {
        return new Promise((resolve, reject) => {
            console.log(logMessage);
            const process = spawn(cmd, args);

            process.stdout.on("data", (data) => console.log(`${cmd} ${args.join(" ")}: ${data.toString().trim()}`));
            process.stderr.on("data", (data) => this.logError(data, `${cmd} ${args.join(" ")} error`));

            process.on("close", (code) => {
                if (code !== 0) return reject(new Error(`${cmd} ${args.join(" ")} failed with code ${code}`));
                resolve();
            });
        });
    }

    logError(errorData, message) {
        const errorMsg = errorData.toString().trim();
        if (errorMsg.includes("error") || errorMsg.includes("failed")) {
            console.error(`${message}: ${errorMsg}`);
        }
    }

    // Function to save participant data
    async saveParticipantData(containerName, participantId, participantName) {
        console.log(`Saving participant: ID = ${participantId}, Name = ${participantName}`);
        if (!this.meetingInfo[containerName]) this.meetingInfo[containerName] = { participants: {} };
        this.meetingInfo[containerName].participants[participantId] = participantName;
    }

    deleteCollector(containerName) {
        for (const [key, collector] of this.activeCollectors.entries()) {
            if (collector.containerName === containerName) {
                this.activeCollectors.delete(key);
                console.log(`Deleted collector for containerName: ${containerName}`);
                return; // Exit after deleting the first matching entry
            }
        }
        console.log(`No collector found for containerName: ${containerName}`);
    }
}

const botManager = new ZoomBotManager();
const PORT = 5000;
botManager.app.listen(PORT, () => {
    console.log(`Zoom Bot Manager running at http://localhost:${PORT}`);
});
