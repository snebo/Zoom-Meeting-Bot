import { exec } from 'child_process'; // for building the docker container
import Docker from 'dockerode'; // preferring this over child processes
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'fs';
import path, { join } from 'path';
import { fileURLToPath } from 'url';
import { transcribeAudio } from './audio-handler.js';
import { registry } from './src/registry.js';

const filepath = fileURLToPath(import.meta.url);
const __dirname = path.dirname(filepath);

const projectRoot = path.join(__dirname);

const docker = new Docker();

const DOCKER_IMAGE_NAME = 'zoombot-zoomsdk'; // name of the docker image

const logDir = join(projectRoot, '/out/logs');
if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });

export async function startContainer(container_name) {
    console.log(`➡️ Attempting to start container: ${container_name}`);

    await ensureImageExists(DOCKER_IMAGE_NAME);
    console.log("finished checking for image");

    console.log(`Creating a new container: ${container_name}`);
    const envVars = [
        `INSTANCE_ID=${container_name}`,
    ];

    const containerPort = "3000/tcp";
    const container = await docker.createContainer({
        Image: 'zoombot-zoomsdk',
        name: container_name,
        Tty: true,
        Env: envVars,
        HostConfig: {
            Binds: [`${projectRoot}:/tmp/meeting-sdk-linux-sample`],
            PortBindings: {
                [containerPort]: [{ HostPort: "" }] // blank means docker can assign whatever
            }
        },
        ExposedPorts: {
            [containerPort]: {}
        }
    });

    await container.start();

    console.log(`Container ${container_name} started`);
    console.log(`Log streaming started for container ${container_name}`);

    streamLogs(container, container_name);

    const info = await container.inspect();

    // add the port it was assigned to metadata
    const hostPort = info.NetworkSettings.Ports[containerPort][0].HostPort;

    const containerInfo = extractMetadata(info);
    containerInfo.hostPort = hostPort;

    return containerInfo;
}

export async function deleteContainer(name) {
    const container = await findContainerByName(name);
    if (!container) {
        return ({ message: "container does not exist" })
    }
    const running = await isRunning(container);
    if (running) {
        throw new Error('container is still running ...')
    }
    await container.remove();
    return ({ message: `container ${name} removed.` })
}

async function findContainerByName(name) {
    const containers = await docker.listContainers({ all: true });
    const match = containers.find(c => c.Names.includes(`/${name}`));
    return match ? docker.getContainer(match.Id) : null;
}

function getLogs(name) {
    const logPath = join(__dirname, './out/logs', `${name}.log`);
    if (!existsSync(logPath)) throw new Error('Log file not found');
    return readFileSync(logPath, 'utf-8')
}

async function isRunning(container) {
    const data = await container.inspect();
    return data.State.Running;
}

function extractMetadata(info) {
    const name = info.Name.replace('/', '');
    return {
        // Container details
        id: containerInfo.Id,
        name: containerInfo.Name.replace('/', ''),
        status: containerInfo.State.Status,
        created: containerInfo.Created,
        hostPort: containerInfo.NetworkSettings.Ports['3000/tcp'] ?
            containerInfo.NetworkSettings.Ports['3000/tcp'][0].HostPort : null,
    };
}

function streamLogs(container, name) {
    console.log(`Setting up log streaming for container ${name}...`);

    const logPath = join(logDir, `${name}.log`);
    const logStream = createWriteStream(logPath, { flags: 'a' });

    // Flag to track if we've already detected the meeting ended
    let meetingEndedDetected = false;

    container.logs(
        { follow: true, stdout: true, stderr: true, since: 0 },
        (err, stream) => {
            if (err) {
                return console.error(`Log error for ${name}:`, err.message);
            }

            // Store stream reference for later cleanup
            container.logStream = stream;

            // Use a more robust implementation that processes whole lines
            let pendingData = '';

            stream.on('data', chunk => {
                const logText = chunk.toString('utf8');

                // Write to log file
                logStream.write(logText);

                // Also print to console for debugging
                console.log(`[${name}]: ${logText.trim()}`);

                // Process the data line by line to handle newlines correctly
                pendingData += logText;
                const lines = pendingData.split('\n');

                // Keep the last line which might be incomplete
                pendingData = lines.pop() || '';

                // save loged users
                const pendingParticipant = {};

                // Check each complete line for our keyword
                for (const line of lines) {
                    // check for meeting start
                    if (line.includes("⏳ connecting to the meeting")) {
                        console.log(`✅ Meeting started detected in container`);
                        try {
                            registry.update(name, { status: 'connected' });
                        } catch (err) {
                            console.log("unable to update status: ", err);
                        }
                    }
                    // check for meeting end
                    if (!meetingEndedDetected && line.includes("✅ meeting ended")) {
                        console.log(`🔚 Meeting ended detected in container ${name}!`);
                        meetingEndedDetected = true;

                        handleMeetingEnded(container, name, logStream).catch(err => {
                            console.error(`Error during meeting ended cleanup: ${err.message}`);
                        });

                        break;
                    }
                    // save participants
                    // first get their ids
                    const participantId = line.match(/Participant ID: (\d+)/);
                    const participantName = line.match(/Participant Name: (.+)/);
                    if (participantId && participantName) {
                        const id = participantId[1];
                        const p_name = participantName[1];

                        const meeting_data = registry.get(name) || { participants: { total_count: 0, list: [] } };
                        // check if the user is already in the list
                        if (pendingParticipant[id]) {
                            console.log(`User ${p_name} (${id}) already logged.`);
                        } else {
                            pendingParticipant[id] = p_name;
                            console.log(`User ${p_name} (${id}) logged.`);
                            meeting_data.participants.list.push({
                                id: id,
                                name: p_name,
                            });

                            meeting_data.participants.total_count++;
                        }
                        // clear the participant id
                        participantId = null;
                        participantName = null;

                        // appednd and update the registry
                        registry.update(name, meeting_data)
                    }

                }
            });
        }
    );
}

async function handleMeetingEnded(container, name, logStream) {
    try {
        console.log(`🧹 Performing cleanup after meeting ended for ${name}...`);

        // 1. Close the log stream properly
        if (container.logStream) {
            container.logStream.destroy();
            delete container.logStream;
        }

        // 2. Close the file write stream
        if (logStream) {
            logStream.end();
        }

        // 3. Record that the meeting has ended
        console.log(`📋 Recording meeting ended for container ${name}...`);
        //post-meeting checks
        registry.update(name, { status: 'ended' });

        // 4. Stop the container
        console.log(`🛑 Stopping container ${name}...`);
        await container.stop({ t: 10 }); // 10 seconds timeout

        // 5. Remove the container
        console.log(`🗑️ Removing container ${name}...`);
        await container.remove();

        console.log(`✅ Cleanup completed for ${name}`);

        // 6. Any additional post-meeting processing
        startCaptionProcessing(name)

        return true;
    } catch (error) {
        console.error(`Failed to complete meeting ended cleanup for ${name}: ${error.message}`);
        throw error;
    }
}

async function ensureImageExists(imageName) {
    const images = await docker.listImages();
    const found = images.some(image => { return image.RepoTags && image.RepoTags.includes(`${imageName}:latest`) });

    if (found) {
        console.log(`Image ${imageName} already exists.`);
        return;
    }

    console.log(`Image ${imageName} not found. Building from docker file...`);
    const tarStream = await docker.buildImage({
        context: projectRoot,
        src: ['Dockerfile', 'compose.yaml', 'bin', 'src', 'package.json', 'out', 'lib']
    },
        { t: imageName, platform: 'linux/amd64' }
    );

    await new Promise((resolve, reject) => {
        docker.modem.followProgress(tarStream, (err, res) => {
            if (err) {
                console.error('Docker build failed: ', err);
                return reject(err)
            }

            console.log(`image ${imageName} built successfully.`);
            resolve(res)
        })
    });

    return new Promise((resolve, reject) => {
        console.log('Building Docker image from:', projectRoot);
        exec(`docker build -t ${imageName} .`, { cwd: projectRoot }, (err, stdout, stderr) => {
            if (err) {
                console.error(`Error building image ${imageName}:`, err);
                return reject(err);
            }
            console.log(`Image ${imageName} built successfully.`);
            resolve();
        });
    });
}

async function startCaptionProcessing(container_name) {
    // audioFilePath = path.join(projectRoot, 'out');
    // audio_file_name = registry.get(container_name).file_name;

    // const audioFilePath = await getFile(audioFilePath, container_name);
    // const renamedFile = audioFilePath.replace('.pcm', '.wav');

    // await convertPcmToWav(audioFilePath, renamedFile);
    // if (existsSync(renamedFile)) {
    //     const transcript = await transcribeAudio(renamedFile);
    //     console.log(`transcribing audio file ${renamedFile}`);
    //     registry.update(container_name, { captions: transcript });
    // }
}
