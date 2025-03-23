const fs = require('fs');
require('dotenv').config();
const path = require('path')
const express = require('express')
const tomlify = require('tomlify'); // converting json to toml
const toml = require('toml'); // for reading a toml file
const { spawn } = require('child_process') // stream docker log to console
const WebSocket = require('ws')
const { getFile, audioFilePath, convertPcmToWav, transcribeAudio } = require('./audio-handler')
const rateLimit = require('express-rate-limit');
const { default: axios } = require('axios');
// const { EncryptionManager } = require('./encryption-manager');

const CONFIG_PATH = path.join(__dirname, 'config.toml') // path to config file
// const DATA_DIR = path.join(__dirname, 'meeting-data')
const AUDIO_OUTPUT_PATH = path.join(__dirname, "out", "build")
console.log(AUDIO_OUTPUT_PATH)

const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15min window
    max: 30, // limit each ip to 30 requests per window
    message: 'Too many requests. Please try again later.',
    standardHeaders: true,
    legacyHeaders: false,
})

// Function to refresh the access token
async function refreshZoomToken(REFRESH_TOKEN) {
    try {
        // Create authorization string (Base64 encoded client_id:client_secret)
        console.log("values being sent: ", { "token": REFRESH_TOKEN, "client_id": process.env.ZOOM_CLIENT_ID, "client_secret": process.env.ZOOM_CLIENT_SECRET })

        const authorization = Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString('base64');

        // Make request to Zoom OAuth token endpoint
        const response = await axios({
            method: 'post',
            url: 'https://zoom.us/oauth/token',
            headers: {
                'Authorization': `Basic ${authorization}`,
                'Content-Type': 'application/x-www-form-urlencoded'
            },
            data: new URLSearchParams({
                'grant_type': 'refresh_token',
                'refresh_token': REFRESH_TOKEN
            })
        });

        // Return the new tokens
        const output = {
            access_token: response.data.access_token,
            refresh_token: response.data.refresh_token,
            expires_in: response.data.expires_in
        };
        console.log("server response: ", output)
        return output;
    } catch (error) {
        console.error('Error refreshing Zoom token:', error.response?.data || error.message);
        throw error;
    }
}

async function verifyAccessToken(accessToken) {
    try {
        // Make a request to the Zoom API to get user info (a simple endpoint to test)
        const response = await axios({
            method: 'get',
            url: 'https://api.zoom.us/v2/users/me',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json'
            }
        });

        console.log('Token verification successful');
        return response.data;
    } catch (error) {
        console.error('Token verification failed:', error.response?.data || error.message);
        throw error;
    }
}

async function getZakToken(accessToken) {
    try {
        const respones = await axios({
            method: 'get',
            url: 'https://api.zoom.us/v2/users/me/token?type=zak',
            headers: {
                "Authorization": `Bearer ${accessToken}`,
            }
        })

        if (respones.data.token) {
            return respones.data.token
        }
        return ''
    } catch (error) {
        console.error('Token verification failed:', error.response?.data || error.message);
        throw error;
    }
}


class ZoomBotManager {
    constructor() {
        this.meetingId;
        this.app = express();
        this.wsServer = null;
        this.activeCollectors = new Map();
        this.meetingInfo = {};
        this.setupExpress();
        this.setupWebSocket();
        this.audioContainer = '' // store the audio file name
        // this.encryptionManager = new EncryptionManager(process.env.ENCRYPTION_KEY); // if we ever do decide to encrypt our server responses
    }
    setupExpress() {
        this.app.use(express.json());

        // Enable CORS for all origins
        this.app.use((req, res, next) => {
            res.header("Access-Control-Allow-Origin", "*"); // Allow all origins
            res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS"); // Allow specific methods
            res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, ngrok-skip-browser-warning"); // Allow specific headers including ngrok-skip-browser-warning

            // Handle preflight requests (OPTIONS) || this is required for ngrok
            if (req.method === 'OPTIONS') {
                return res.status(200).end();
            }
            next();
        });

        // Apply rate limiting to all routes
        this.app.use('/join-meeting', limiter);
        this.app.use('/meeting', limiter);

        // More specific rate limits for sensitive endpoints
        const strictLimiter = rateLimit({
            windowMs: 60 * 60 * 1000, // 1 hour
            max: 20
        });
        this.app.use('/config', strictLimiter);

        // change config file for each instance
        this.app.get('/config', this.handleGetConfig.bind(this));
        this.app.post('/join-meeting', this.handlePostConfig.bind(this));

        // meeting informationn endpoints
        this.app.get('/meeting/:meetingId/data', this.handleGetMeetingData.bind(this));
        this.app.get('/meetings', this.handleGetActiveMeetings.bind(this));

        this.app.get('/simple-request', (req, res) => {
            const { access_tok } = req.body
            const response = axios.get('https://api.zoom.us/v2/users/me', {
                headers: {
                    "Authorization": "Brearer " + access_tok
                }
            })
            res.json({ ok: true, data: response.data });
        })

        this.app.get('/refresh-token', (req, res) => {
            const { token } = req.body
            console.log("token", token);
            try {
                const response = axios.post('https://zoom.us/oauth/token', null, {
                    params: {
                        grant_type: 'refresh_token',
                        refresh_token: token
                    },
                    headers: {
                        'Authorization': `Basic ${Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString('base64')}`,
                    }
                })
                res.json(response.data);
            } catch (error) {
                console.error(error);
            }

        })

        this.app.get('/refresh-zoom-token', async (req, res) => {
            try {
                const { refresh_token } = req.body;
                // Get new tokens
                const tokens = await refreshZoomToken(refresh_token);

                // Verify the new access token works
                const userInfo = await verifyAccessToken(tokens.access_token);

                // Return success response
                res.json({
                    success: true,
                    message: 'Token refreshed and verified successfully',
                    tokens: {
                        accessToken: tokens.access_token,
                        expiresIn: tokens.expires_in
                    },
                    userInfo
                });
            } catch (error) {
                res.status(500).json({
                    success: false,
                    message: 'Failed to refresh or verify token',
                    error: error.response?.data || error.message
                });
            }
        });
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
            delete formatted_config['oauth-token']
            delete formatted_config['caption-output-path']
            delete formatted_config['participant-output-path']
            delete formatted_config['zak']
            delete formatted_config['oauth-token']
            res.json(formatted_config);
        } catch (err) {
            console.error(err);
            res.status(500).json({ error: "Unable to read config file" });
        }
    }
    extractMeetingId(joinUrl) {
        // Find the last slash position
        const lastSlashPos = joinUrl.lastIndexOf('/');
        if (lastSlashPos !== -1) {
            // Extract the meeting ID
            let meetingId = joinUrl.substring(lastSlashPos + 1);

            // Find the position of the query string
            const queryPos = meetingId.indexOf('?');
            if (queryPos !== -1) {
                meetingId = meetingId.substring(0, queryPos);
            }

            // Remove trailing .1 if it exists
            const dotIndex = meetingId.indexOf('.1');
            if (dotIndex !== -1) {
                meetingId = meetingId.substring(0, dotIndex);
            }

            return meetingId;
        }
        return "";
    }
    async getAccessToken(refresh) {
        const refreshToken = refresh;
        console.log("refresh key: ", refreshToken)
        const clientId = process.env.ZOOM_CLIENT_ID;
        const clientSecret = process.env.ZOOM_CLIENT_SECRET;

        // Create the authorization header
        const authHeader = 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

        try {
            const response = await axios.post('https://zoom.us/oauth/token', new URLSearchParams({
                grant_type: 'refresh_token',
                refresh_token: refreshToken
            }).toString(), {
                headers: {
                    'Authorization': authHeader,
                    'Content-Type': 'application/x-www-form-urlencoded'
                }
            });

            // Send the response back to the client
            return (response.data)
        } catch (error) {
            console.error('Error refreshing token:', error.response.data);
            return ''
        }
    }
    async handlePostConfig(req, res) {
        const { display_name, join_url, meeting_id, meeting_password, refresh_token } = req.body; // get req body params
        if (!display_name || !join_url) {
            return res.status(400).json({ error: "Missing critical parameters for creating bot instance" });
        }
        try {



            const config = toml.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')); // conert config to json
            // set new parameters in the 

            if (display_name) config['display-name'] = display_name;
            if (join_url) config['join-url'] = join_url;
            if (meeting_id) config['meeting-id'] = meeting_id;
            if (meeting_password) config['password'] = meeting_password;
            if (refresh_token) {
                const meetingId = meeting_id ? meeting_id : this.extractMeetingId(join_url);
                console.log('meeting id: ', meetingId)
                try {
                    const tokens = await refreshZoomToken(refresh_token);
                    console.log('access token: ', tokens.access_token);

                    const zak_token = await getZakToken(tokens.access_token)
                    if (!(zak_token === '')) tokens.zak_token = zak_token;
                    console.log('zak token: ', tokens.zak_token);

                    const response = await axios.get(`https://api.zoom.us/v2/meetings/${meetingId}/jointoken/local_recording`, {
                        headers: {
                            'Authorization': `Bearer ${tokens.access_token}`,
                            'Content-Type': 'application/json'
                        }
                    });
                    console.log('local recording join token: ', response.data.local_recording_join_token || response.data)
                    const localRecordingJoinToken = response.data.token;
                    if (localRecordingJoinToken) config['oauth-token'] = localRecordingJoinToken;
                    if (tokens.zak_token) config['zak'] = tokens.zak_token;
                } catch (apiError) {
                    console.error('API request error:', apiError.response ? apiError.response.data : apiError.message);
                    return res.status(500).json({ error: apiError.message });
                }
            }
            config.RawAudio['file'] = `${display_name}_${new Date()}_audio_rec.pcm`;
            // save the audio file name
            this.audioContainer = config.RawAudio['file']
            console.log(config)
            // write the new file
            fs.writeFileSync(CONFIG_PATH, tomlify(config, { space: 2 }))

            // Start the Docker container with the new config
            this.meetingId = join_url || meeting_id
            const containerName = await this.restartContainer();

            // Create a new data collector for this meeting
            const collector = await this.createDataCollector(join_url || meeting_id, containerName);
            this.activeCollectors.set(join_url || meeting_id, collector);

            console.log("bot started")

            res.json({
                ok: true,
                message: "Bot configured and data collection started",
                containerName: containerName,
                meetingId: meeting_id || join_url,
                collectorStatus: collector.status,
                captions: collector.captions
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
            metrics: {
                participantCount: 0,
                captionCount: 0,
                eventCount: 0
            }
        };
    }
    // optional || not used yet
    handleWebSocketConnection(ws) {
        // websocket logic
    }

    // optional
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
            const activeMeetings = Array.from(this.activeCollectors.entries()).map(([meetingId, collector]) => {
                const duration = Date.now() - collector.startTime;
                const durationInMinutes = Math.floor(duration / (1000 * 60));

                // 🏷 Ensure meeting info exists before accessing participants
                const meetingData = this.meetingInfo[`zoomsdk_${collector.containerName}`] || { participants: {}, captions: [] };

                console.log("📡 Meeting Info:", this.meetingInfo); // Debugging
                console.log("👥 Participants in Meeting:", meetingData.participants);
                console.log("🏷 Captions in Meeting:", meetingData.captions);

                return {
                    meetingId,
                    collectorName: collector.containerName,
                    participantInfo: meetingData.participants, //Prevents undefined errors
                    captions: meetingData.captions || [],
                    status: collector.status,
                    startTime: collector.startTime,
                    durationMinutes: durationInMinutes,
                    metrics: {
                        totalParticipants: meetingData.participants.length,
                        totalEvents: collector.metrics.eventCount
                    },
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
        deleteOldFiles(AUDIO_OUTPUT_PATH);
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
        console.log(`📡 Streaming logs for container: ${containerName}`);

        const dockerLogs = spawn("docker", ["compose", "logs", "-f"]);

        let pendingParticipant = {}; // Store ID before its name appears

        dockerLogs.stdout.on("data", (logData) => {
            const logLines = logData.toString().trim().split("\n"); // Split logs into multiple lines
            logLines.forEach(async (logMessage) => {
                if (!logMessage.includes("| ⏳")) {
                    console.log(logMessage); // ✅ Show logs in terminal
                }

                // 🏷 Extract container name
                const containerMatch = logMessage.match(/^(\S+)\s+\|/);
                const detectedContainerName = containerMatch ? containerMatch[1].trim() : containerName;

                // 🏷 Capture participant ID first, but don’t save yet
                const participantIdMatch = logMessage.match(/Participant ID: (\d+)/);
                if (participantIdMatch) {
                    pendingParticipant[detectedContainerName] = {
                        id: participantIdMatch[1],
                        name: null // Name will be assigned when found
                    };
                    return; // Wait for name to appear
                }

                // 🏷 If a name appears, pair it with the last ID & save
                const participantNameMatch = logMessage.match(/Participant name: (.+)/);
                if (participantNameMatch && pendingParticipant[detectedContainerName]?.id) {
                    const participantName = participantNameMatch[1];

                    console.log(`📌 Saving participant - ID: ${pendingParticipant[detectedContainerName].id}, Name: ${participantName} (Container: ${detectedContainerName})`);
                    this.saveParticipantData(detectedContainerName, pendingParticipant[detectedContainerName].id, participantName);

                    delete pendingParticipant[detectedContainerName]; // Clear stored ID after saving
                }

                // 🛑 Stop container if meeting ends
                if (logMessage.includes("✅ meeting ended")) {
                    console.log(`🔴 Meeting ended detected for ${detectedContainerName}. Stopping container...`);
                    this.stopDockerContainer(detectedContainerName);

                    // get the audio file
                    const audiofile = await getFile(audioFilePath, this.audioContainer)
                    // start the conversion of the audio file
                    const audiofile2 = audiofile.replace(/\.pcm$/, '')
                    await convertPcmToWav(audiofile, audiofile2)
                    // start the transcription

                    // check if the file exists
                    if (fs.existsSync(audiofile2 + '_0.wav')) {
                        const transcript = await transcribeAudio(audiofile2 + '_0.wav')
                        this.saveCaptionData(detectedContainerName, transcript)
                    }
                }
            });
        });

        dockerLogs.stderr.on("data", (logError) => this.logError(logError, "Error fetching logs"));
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
                    // rather than removing, wanna change the status to closed
                    const meetingId = this.meetingId;

                    // Check if the meeting exists in activeCollectors
                    if (this.activeCollectors.has(meetingId)) {
                        const collector = this.activeCollectors.get(meetingId);

                        // Change the status
                        collector.status = "ended";
                        console.log(`✅ Updated status of meeting ${meetingId} to:`, collector.status);
                    }

                    // remove from active containers
                    // this.deleteCollector(containerName)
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
        console.log(`📌 Saving participant: ID=${participantId}, Name=${participantName} (Container: ${containerName})`);

        if (!this.meetingInfo[containerName]) {
            this.meetingInfo[containerName] = { participants: {} };
        }

        if (!this.meetingInfo[containerName].participants[participantId]) {
            this.meetingInfo[containerName].participants[participantId] = {
                name: participantName,
                joinedAt: new Date().toISOString() // Track when they joined
            };
            console.log(`✅ New participant saved: ${participantName} at ${this.meetingInfo[containerName].participants[participantId].joinedAt}`);
        } else {
            console.log(`⚠️ Participant ${participantName} (ID: ${participantId}) already exists. Keeping original entry.`);
        }
    }
    saveCaptionData(containerName, transcript) {
        // check if container is defined
        if (!this.meetingInfo[containerName]) {
            console.error("No users were found in the meeting")
            this.meetingInfo[containerName] = {}; // creating an empty object in case participants don't register
        }

        console.log('saving transcript')
        if (!this.meetingInfo[containerName].captions) {
            this.meetingInfo[containerName].captions = [];
        }
        this.meetingInfo[containerName].captions.push(transcript);
        console.log(`✅ New caption saved: ${transcript}`);
    }

    deleteCollector(containerName) {
        for (const [key, collector] of this.activeCollectors.entries()) {
            console.log(`Checking ${collector.containerName} === ${containerName}`);
            if (`zoomsdk_${collector.containerName}` === containerName) {
                this.activeCollectors.delete(key);
                console.log(`Deleted collector for containerName: ${containerName}`);
                return; // Exit after deleting the first matching entry
            }
        }
        console.log(`No collector found for containerName: ${containerName}`);
    }
}

function deleteOldFiles(folderPath) {
    const now = new Date();
    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);

    fs.readdir(folderPath, (err, files) => {
        if (err) {
            console.error("Error reading directory:", err);
            return;
        }

        files.forEach((file) => {
            const match = file.match(
                /(\w+)-Bot_(\w{3}) (\w{3}) (\d{2}) (\d{4}) (\d{2}:\d{2}:\d{2}) GMT/
            );

            if (match) {
                const fileDateStr = `${match[3]} ${match[4]} ${match[5]} ${match[6]} GMT`;
                const fileDate = new Date(fileDateStr);

                if (fileDate < threeDaysAgo) {
                    const filePath = path.join(folderPath, file);
                    fs.unlink(filePath, (err) => {
                        if (err) {
                            console.error("Error deleting file:", filePath, err);
                        } else {
                            console.log("Deleted:", filePath);
                        }
                    });
                }
            }
        });
    });
}

const botManager = new ZoomBotManager();
const PORT = process.env.PORT || 5000;
botManager.app.listen(PORT, () => {
    console.log(`Zoom Bot Manager running at http://localhost:${PORT}`);
});
