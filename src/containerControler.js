import { exec } from 'child_process'; // for building the docker container
import Docker from 'dockerode'; // preferring this over child processes
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'fs';
import { register } from 'module';
import path, { join } from 'path';
import { fileURLToPath } from 'url';

const filepath = fileURLToPath(import.meta.url);
const __dirname = path.dirname(filepath);

const docker = new Docker();
const cachedContiners = {};

const DOCKER_IMAGE_NAME = 'zoombot-zoomsdk'; // name of the docker image

// start or reuse (same name) a container
// export async function startContainer(container_name) {
//     console.log(`starting container (${container_name})...`)
//     // Check for existing container
//     const existing = await findContainerByName(container_name);
//     if (existing) {
//         console.log(`Found existing container: ${container_name}`);
//         const info = await existing.inspect();

//         if (info.State.Running) {
//             console.log(`Container ${container_name} is already running`);
//             return extractMetadata(info);
//         } else {
//             console.log(`Starting existing container: ${container_name}`);
//             await existing.start();
//             const updatedInfo = await existing.inspect();
//             return extractMetadata(updatedInfo);
//         }
//     }

//     // create a new container
//     console.log('creating a new container ...')
//     const envVars = [
//         `INSTANCE_ID=${container_name}`,
//     ];
//     const container = await docker.createContainer({
//         Image: 'zoom-bot',
//         name: container_name,
//         Tty: true,
//         AttachStdout: true,
//         AttachStderr: true,
//         Env: envVars,
//     });

//     await container.start();
//     console.log(`Container ${container_name} started`);
//     streamLogs(container, container_name);
//     console.log(`Container logs are being streamed to ${join(__dirname, '../../out/logs', `${container_name}.log`)}`);

//     const info = await container.inspect();
//     const metadata = extractMetadata(info);
//     cachedContiners[container_name] = metadata;

//     return metadata;
// }

const logDir = join(__dirname, '../out/logs');
if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });

export async function startContainer(container_name) {
    console.log(`➡️ Attempting to start container: ${container_name}`);

    ensureImageExists(DOCKER_IMAGE_NAME);
    console.log("finished checking for image");

    const existing = await findContainerByName(container_name);
    if (existing) {
        const running = await isRunning(existing);
        if (running) {
            console.log(`Container ${container_name} is already running`);
            const info = await existing.inspect();
            const metadata = extractMetadata(info);
            cachedContiners[container_name] = metadata;
            return metadata;
        } else {
            console.log(`Container ${container_name} is not running. Starting it now...`);
            await existing.start();
            streamLogs(existing, container_name);
            const info = await existing.inspect();
            const metadata = extractMetadata(info);
            cachedContiners[container_name] = metadata;
            return metadata;
        }
    }

    console.log(`Creating a new container: ${container_name}`);
    const envVars = [
        `INSTANCE_ID=${container_name}`,
    ];

    const container = await docker.createContainer({
        Image: 'zoombot-zoomsdk',
        name: container_name,
        Tty: true,
        AttachStdout: true,
        AttachStderr: true,
        Env: envVars,
    });

    await container.start();
    console.log(`Container ${container_name} started`);

    // start log streaming
    await new Promise((resolve, reject) => {
        const logPath = join(logDir, `${container_name}.log`);
        const logStream = createWriteStream(logPath, { flags: 'a' });

        container.logs(
            { follow: true, stdout: true, stderr: true, since: 0 },
            (err, stream) => {
                if (err) {
                    console.error(`❌ Error attaching log stream: ${err.message}`);
                    return reject(err);
                }

                stream.on('end', () => logStream.end());
                stream.on('error', (err) => {
                    console.error('❌ Log stream error:', err.message);
                    reject(err);
                });

                stream.pipe(logStream);
                console.log(`📦 Logs for '${container_name}' are being streamed to: ${logPath}`);

                resolve(); // <- Wait until logs are attached before returning
            }
        );
    });

    const info = await container.inspect();
    const metadata = extractMetadata(info);
    cachedContiners[container_name] = metadata;

    return metadata;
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
    const logPath = join(__dirname, '../../../out/logs', `${name}.log`);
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
        name,
        containerId: info.Id,
        status: info.State.Status,
        startTime: info.State.StartedAt,
        logPath: `logs/${name}.log`,
    };
}

function streamLogs(container, name) {
    console.log(`Setting up log streaming for container ${name}...`);

    // Create log directory if it doesn't exist
    const logDir = join(__dirname, '../../../out/logs');
    if (!existsSync(logDir)) {
        mkdirSync(logDir, { recursive: true });
    }

    const logPath = join(logDir, `${name}.log`);
    const logStream = createWriteStream(logPath, { flags: 'a' });

    // Buffer to check for "meeting ended" text
    let logBuffer = '';

    container.logs(
        { follow: true, stdout: true, stderr: true, since: 0 },
        (err, stream) => {
            if (err) {
                return console.error(`Log error for ${name}:`, err.message);
            }

            // Store stream reference for later cleanup
            container.logStream = stream;

            stream.on('data', chunk => {
                const logText = chunk.toString();

                // Write to log file
                logStream.write(logText);

                // Add to buffer and check for "meeting ended"
                logBuffer += logText;
                if (logBuffer.includes("meeting ended")) {
                    console.log(`🔚 Meeting ended detected in container ${name}`);
                    handleMeetingEnded(container, name, logStream).catch(err => {
                        console.error(`Error during meeting ended cleanup: ${err.message}`);
                    });
                }

                // Keep buffer size manageable
                if (logBuffer.length > 10000) {
                    logBuffer = logBuffer.slice(-5000);
                }
            });

            stream.on('end', () => {
                console.log(`Log stream ended for container ${name}`);
                logStream.end();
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
        register.update(name, { status: 'ended' });

        // 4. Stop the container
        console.log(`🛑 Stopping container ${name}...`);
        await container.stop({ t: 10 }); // 10 seconds timeout

        // 5. Remove the container
        console.log(`🗑️ Removing container ${name}...`);
        await container.remove();

        console.log(`✅ Cleanup completed for ${name}`);

        // 6. Any additional post-meeting processing you need
        // postMeetingProcessing(name);

        return true;
    } catch (error) {
        console.error(`Failed to complete meeting ended cleanup for ${name}: ${error.message}`);
        throw error;
    }
}

async function ensureImageExists(imageName) {
    const images = await docker.listContainers();
    const found = images.some(image => { return image.RepoTags && image.RepoTags.includes(`${imageName}:latest`) });
    const projectRoot = path.join(__dirname, '..');

    if (found) {
        console.log(`Image ${imageName} already exists.`);
        return;
    }

    console.log(`Image ${imageName} not found. Building from docker file...`);

    return new Promise((resolve, reject) => {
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