// import { exec } from 'child_process'; // for building the docker container
// import Docker from 'dockerode'; // preferring this over child processes
// import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'fs';
// import { register } from 'module';
// import path, { join } from 'path';
// import tar from 'tar-fs';
// import { fileURLToPath } from 'url';

// const filepath = fileURLToPath(import.meta.url);
// const __dirname = path.dirname(filepath);

// const projectRoot = path.join(__dirname);

// const docker = new Docker();
// const cachedContiners = {};

// const DOCKER_IMAGE_NAME = 'zoombot-zoomsdk'; // name of the docker image

// const logDir = join(projectRoot, '/out/logs');
// if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });

// export async function startContainer(container_name) {
//     console.log(`➡️ Attempting to start container: ${container_name}`);

//     await ensureImageExists(DOCKER_IMAGE_NAME);
//     console.log("finished checking for image");

//     const existing = await findContainerByName(container_name);
//     if (existing) {
//         const running = await isRunning(existing);
//         if (running) {
//             console.log(`Container ${container_name} is already running`);
//             const info = await existing.inspect();
//             const metadata = extractMetadata(info);
//             cachedContiners[container_name] = metadata;
//             return metadata;
//         } else {
//             console.log(`Container ${container_name} is not running. Starting it now...`);
//             await existing.start();
//             streamLogs(existing, container_name);
//             const info = await existing.inspect();
//             const metadata = extractMetadata(info);
//             cachedContiners[container_name] = metadata;
//             return metadata;
//         }
//     }

//     console.log(`Creating a new container: ${container_name}`);
//     const envVars = [
//         `INSTANCE_ID=${container_name}`,
//     ];

//     const container = await docker.createContainer({
//         Image: 'zoombot-zoomsdk',
//         name: container_name,
//         Tty: true,
//         Env: envVars,
//         HostConfig: {
//             Binds: [`${projectRoot}:/tmp/meeting-sdk-linux-sample`],
//             PortBindings: {
//                 "3000/tcp": [{ HostPort: "3000" }]
//             }
//         },
//         ExposedPorts: {
//             "3000/tcp": {}
//         }
//     });

//     await container.start();
//     console.log(`Container ${container_name} started`);

//     // start log streaming
//     await new Promise((resolve, reject) => {
//         const logPath = join(logDir, `${container_name}.log`);
//         const logStream = createWriteStream(logPath, { flags: 'a' });

//         container.logs(
//             { follow: true, stdout: true, stderr: true, since: 0 },
//             (err, stream) => {
//                 if (err) {
//                     console.error(`❌ Error attaching log stream: ${err.message}`);
//                     return reject(err);
//                 }

//                 stream.on('end', () => logStream.end());
//                 stream.on('error', (err) => {
//                     console.error('❌ Log stream error:', err.message);
//                     reject(err);
//                 });

//                 stream.pipe(logStream);
//                 console.log(`📦 Logs for '${container_name}' are being streamed to: ${logPath}`);

//                 resolve(); // <- Wait until logs are attached before returning
//             }
//         );
//     });

//     const info = await container.inspect();
//     const metadata = extractMetadata(info);
//     cachedContiners[container_name] = metadata;

//     return metadata;
// }


// export async function deleteContainer(name) {
//     const container = await findContainerByName(name);
//     if (!container) {
//         return ({ message: "container does not exist" })
//     }
//     const running = await isRunning(container);
//     if (running) {
//         throw new Error('container is still running ...')
//     }
//     await container.remove();
//     return ({ message: `container ${name} removed.` })
// }

// async function findContainerByName(name) {
//     const containers = await docker.listContainers({ all: true });
//     const match = containers.find(c => c.Names.includes(`/${name}`));
//     return match ? docker.getContainer(match.Id) : null;
// }

// function getLogs(name) {
//     const logPath = join(__dirname, './out/logs', `${name}.log`);
//     if (!existsSync(logPath)) throw new Error('Log file not found');
//     return readFileSync(logPath, 'utf-8')
// }

// async function isRunning(container) {
//     const data = await container.inspect();
//     return data.State.Running;
// }

// function extractMetadata(info) {
//     const name = info.Name.replace('/', '');
//     return {
//         name,
//         containerId: info.Id,
//         status: info.State.Status,
//         startTime: info.State.StartedAt,
//         logPath: `logs/${name}.log`,
//     };
// }

// function streamLogs(container, name) {
//     console.log(`Setting up log streaming for container ${name}...`);

//     // Create log directory if it doesn't exist
//     const logDir = join(projectRoot, './out/logs');
//     if (!existsSync(logDir)) {
//         mkdirSync(logDir, { recursive: true });
//     }

//     const logPath = join(logDir, `${name}.log`);
//     const logStream = createWriteStream(logPath, { flags: 'a' });

//     // Buffer to check for "meeting ended" text
//     let logBuffer = '';

//     container.logs(
//         { follow: true, stdout: true, stderr: true, since: 0 },
//         (err, stream) => {
//             if (err) {
//                 return console.error(`Log error for ${name}:`, err.message);
//             }
//             // Store stream reference for later cleanup
//             container.logStream = stream;

//             stream.on('data', chunk => {
//                 const logText = chunk.toString();

//                 // Write to log file
//                 logStream.write(logText);

//                 // Add to buffer and check for "meeting ended"
//                 logBuffer += logText;
//                 if (logBuffer.includes("meeting ended")) {
//                     console.log(`🔚 Meeting ended detected in container ${name}`);
//                     handleMeetingEnded(container, name, logStream).catch(err => {
//                         console.error(`Error during meeting ended cleanup: ${err.message}`);
//                     });
//                 }

//                 // Keep buffer size manageable
//                 if (logBuffer.length > 10000) {
//                     logBuffer = logBuffer.slice(-5000);
//                 }
//             });

//             stream.on('end', () => {
//                 console.log(`Log stream ended for container ${name}`);
//                 logStream.end();
//             });
//         }
//     );
// }

// async function handleMeetingEnded(container, name, logStream) {
//     try {
//         console.log(`🧹 Performing cleanup after meeting ended for ${name}...`);

//         // 1. Close the log stream properly
//         if (container.logStream) {
//             container.logStream.destroy();
//             delete container.logStream;
//         }

//         // 2. Close the file write stream
//         if (logStream) {
//             logStream.end();
//         }

//         // 3. Record that the meeting has ended
//         console.log(`📋 Recording meeting ended for container ${name}...`);
//         //post-meeting checks
//         register.update(name, { status: 'ended' });

//         // 4. Stop the container
//         console.log(`🛑 Stopping container ${name}...`);
//         await container.stop({ t: 10 }); // 10 seconds timeout

//         // 5. Remove the container
//         console.log(`🗑️ Removing container ${name}...`);
//         await container.remove();

//         console.log(`✅ Cleanup completed for ${name}`);

//         // 6. Any additional post-meeting processing you need
//         // postMeetingProcessing(name);

//         return true;
//     } catch (error) {
//         console.error(`Failed to complete meeting ended cleanup for ${name}: ${error.message}`);
//         throw error;
//     }
// }

// async function ensureImageExists(imageName) {
//     const images = await docker.listImages();
//     const found = images.some(image => { return image.RepoTags && image.RepoTags.includes(`${imageName}:latest`) });

//     if (found) {
//         console.log(`Image ${imageName} already exists.`);
//         return;
//     }

//     console.log(`Image ${imageName} not found. Building from docker file...`);
//     const tarStream = await docker.buildImage({
//         context: projectRoot,
//         src: ['Dockerfile', 'compose.yaml', 'bin', 'src', 'package.json', 'out', 'lib']
//     },
//         { t: imageName, platform: 'linux/amd64' }
//     );

//     await new Promise((resolve, reject) => {
//         docker.modem.followProgress(tarStream, (err, res) => {
//             if (err) {
//                 console.error('Docker build failed: ', err);
//                 return reject(err)
//             }

//             console.log(`image ${imageName} built successfully.`);
//             resolve(res)
//         })
//     });

//     return new Promise((resolve, reject) => {
//         console.log('Building Docker image from:', projectRoot);
//         exec(`docker build -t ${imageName} .`, { cwd: projectRoot }, (err, stdout, stderr) => {
//             if (err) {
//                 console.error(`Error building image ${imageName}:`, err);
//                 return reject(err);
//             }
//             console.log(`Image ${imageName} built successfully.`);
//             resolve();
//         });
//     });
// }


// ==================================================================
import { exec } from 'child_process'; // for building the docker container
import Docker from 'dockerode'; // preferring this over child processes
import { createWriteStream, existsSync, mkdirSync, readFileSync } from 'fs';
import { register } from 'module';
import path, { join } from 'path';
import tar from 'tar-fs';
import { fileURLToPath } from 'url';

const filepath = fileURLToPath(import.meta.url);
const __dirname = path.dirname(filepath);

const projectRoot = path.join(__dirname);

const docker = new Docker();
const cachedContiners = {};

const DOCKER_IMAGE_NAME = 'zoombot-zoomsdk'; // name of the docker image

const logDir = join(projectRoot, '/out/logs');
if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });

export async function startContainer(container_name) {
    console.log(`➡️ Attempting to start container: ${container_name}`);

    await ensureImageExists(DOCKER_IMAGE_NAME);
    console.log("✅ Image check completed");

    const existing = await findContainerByName(container_name);
    if (existing) {
        const running = await isRunning(existing);
        if (running) {
            console.log(`🔄 Container ${container_name} is already running`);
            const info = await existing.inspect();
            console.log(`📊 Container info: ID=${info.Id.substring(0, 12)}, Status=${info.State.Status}`);
            const metadata = extractMetadata(info);
            cachedContiners[container_name] = metadata;
            return metadata;
        } else {
            console.log(`🔄 Container ${container_name} is not running. Starting it now...`);
            await existing.start();
            console.log(`✅ Container ${container_name} started successfully`);
            streamLogs(existing, container_name);
            const info = await existing.inspect();
            const metadata = extractMetadata(info);
            cachedContiners[container_name] = metadata;
            return metadata;
        }
    }

    console.log(`🆕 Creating a new container: ${container_name}`);
    const envVars = [
        `INSTANCE_ID=${container_name}`,
    ];

    console.log(`📝 Container configuration:
    - Image: ${DOCKER_IMAGE_NAME}
    - Name: ${container_name}
    - Environment: ${envVars.join(', ')}
    - Binds: ${projectRoot}:/tmp/meeting-sdk-linux-sample
    - Ports: 3000/tcp -> Host:3000`);

    const container = await docker.createContainer({
        Image: 'zoombot-zoomsdk',
        name: container_name,
        Tty: true,
        Env: envVars,
        HostConfig: {
            Binds: [`${projectRoot}:/tmp/meeting-sdk-linux-sample`],
            PortBindings: {
                "3000/tcp": [{ HostPort: "3000" }]
            }
        },
        ExposedPorts: {
            "3000/tcp": {}
        }
    });

    console.log(`✅ Container created with ID: ${container.id.substring(0, 12)}`);
    await container.start();
    console.log(`✅ Container ${container_name} started successfully`);

    // start log streaming
    await new Promise((resolve, reject) => {
        const logPath = join(logDir, `${container_name}.log`);
        const logStream = createWriteStream(logPath, { flags: 'a' });

        console.log(`📋 Setting up log streaming to ${logPath}`);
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
    console.log(`🗑️ Attempting to delete container: ${name}`);
    const container = await findContainerByName(name);
    if (!container) {
        console.log(`ℹ️ Container ${name} does not exist`);
        return ({ message: "container does not exist" });
    }

    const running = await isRunning(container);
    if (running) {
        console.error(`❌ Cannot delete: container ${name} is still running`);
        throw new Error('container is still running ...');
    }

    await container.remove();
    console.log(`✅ Container ${name} removed successfully`);
    return ({ message: `container ${name} removed.` });
}

async function findContainerByName(name) {
    console.log(`🔍 Searching for container: ${name}`);
    const containers = await docker.listContainers({ all: true });
    const match = containers.find(c => c.Names.includes(`/${name}`));
    if (match) {
        console.log(`✅ Found container: ${name} (ID: ${match.Id.substring(0, 12)})`);
        return docker.getContainer(match.Id);
    } else {
        console.log(`ℹ️ Container ${name} not found`);
        return null;
    }
}

function getLogs(name) {
    console.log(`📖 Retrieving logs for container: ${name}`);
    const logPath = join(__dirname, './out/logs', `${name}.log`);
    if (!existsSync(logPath)) {
        console.error(`❌ Log file not found for ${name}`);
        throw new Error('Log file not found');
    }
    console.log(`✅ Retrieved logs from ${logPath}`);
    return readFileSync(logPath, 'utf-8');
}

async function isRunning(container) {
    const data = await container.inspect();
    console.log(`🔍 Container status check: ${data.Name} is ${data.State.Status}`);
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
    console.log(`📋 Setting up log streaming for container ${name}...`);

    // Create log directory if it doesn't exist
    const logDir = join(projectRoot, './out/logs');
    if (!existsSync(logDir)) {
        console.log(`📁 Creating log directory: ${logDir}`);
        mkdirSync(logDir, { recursive: true });
    }

    const logPath = join(logDir, `${name}.log`);
    const logStream = createWriteStream(logPath, { flags: 'a' });
    console.log(`📝 Log file created at: ${logPath}`);

    // Buffer to check for "meeting ended" text
    let logBuffer = '';

    container.logs(
        { follow: true, stdout: true, stderr: true, since: 0 },
        (err, stream) => {
            if (err) {
                console.error(`❌ Log error for ${name}:`, err.message);
                return;
            }

            console.log(`✅ Log stream attached to container ${name}`);
            // Store stream reference for later cleanup
            container.logStream = stream;

            stream.on('data', chunk => {
                const logText = chunk.toString();

                // Write to log file
                logStream.write(logText);

                // Also output to console for visibility
                console.log(`🐳 [${name}]: ${logText.trim()}`);

                // Add to buffer and check for "meeting ended"
                logBuffer += logText;
                if (logBuffer.includes("meeting ended")) {
                    console.log(`🔚 Meeting ended detected in container ${name}`);
                    handleMeetingEnded(container, name, logStream).catch(err => {
                        console.error(`❌ Error during meeting ended cleanup: ${err.message}`);
                    });
                }

                // Keep buffer size manageable
                if (logBuffer.length > 10000) {
                    logBuffer = logBuffer.slice(-5000);
                }
            });

            stream.on('end', () => {
                console.log(`📋 Log stream ended for container ${name}`);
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
            console.log(`✅ Closing log stream for ${name}`);
            container.logStream.destroy();
            delete container.logStream;
        }

        // 2. Close the file write stream
        if (logStream) {
            console.log(`✅ Closing log file for ${name}`);
            logStream.end();
        }

        // 3. Record that the meeting has ended
        console.log(`📋 Recording meeting ended for container ${name}...`);
        //post-meeting checks
        register.update(name, { status: 'ended' });
        console.log(`✅ Updated status for ${name} to 'ended'`);

        // 4. Stop the container
        console.log(`🛑 Stopping container ${name}...`);
        await container.stop({ t: 10 }); // 10 seconds timeout
        console.log(`✅ Container ${name} stopped`);

        // 5. Remove the container
        console.log(`🗑️ Removing container ${name}...`);
        await container.remove();
        console.log(`✅ Container ${name} removed`);

        console.log(`✅ Cleanup completed for ${name}`);

        // 6. Any additional post-meeting processing you need
        // postMeetingProcessing(name);

        return true;
    } catch (error) {
        console.error(`❌ Failed to complete meeting ended cleanup for ${name}: ${error.message}`);
        throw error;
    }
}

async function ensureImageExists(imageName) {
    console.log(`🔍 Checking if Docker image ${imageName} exists...`);
    const images = await docker.listImages();
    const found = images.some(image => {
        const hasTag = image.RepoTags && image.RepoTags.includes(`${imageName}:latest`);
        if (hasTag) {
            console.log(`📦 Found image: ${imageName}:latest (ID: ${image.Id.substring(0, 12)})`);
        }
        return hasTag;
    });

    if (found) {
        console.log(`✅ Image ${imageName} already exists.`);
        return;
    }

    console.log(`🏗️ Image ${imageName} not found. Building from Dockerfile...`);
    console.log(`📁 Build context: ${projectRoot}`);
    console.log(`📋 Including: Dockerfile, compose.yaml, bin, src, package.json, out, lib`);

    // Use Dockerode's buildImage API with detailed logging
    try {
        const tarStream = tar.pack(projectRoot, {
            entries: ['Dockerfile', 'compose.yaml', 'bin', 'src', 'package.json', 'out', 'lib']
        });

        console.log(`🔄 Building Docker image ${imageName}...`);
        const stream = await docker.buildImage(tarStream, {
            t: imageName,
            platform: 'linux/amd64'
        });

        // Stream build logs
        await new Promise((resolve, reject) => {
            docker.modem.followProgress(
                stream,
                (err, output) => {
                    if (err) {
                        console.error(`❌ Docker build failed: ${err.message}`);
                        return reject(err);
                    }
                    console.log(`✅ Docker image ${imageName} built successfully`);
                    resolve(output);
                },
                (event) => {
                    // This is called for each line of output
                    if (event.stream && event.stream.trim()) {
                        console.log(`🐳 [BUILD]: ${event.stream.trim()}`);
                    }
                    if (event.error) {
                        console.error(`❌ [BUILD ERROR]: ${event.error}`);
                    }
                    if (event.status) {
                        let message = event.status;
                        if (event.progress) message += ` ${event.progress}`;
                        console.log(`🐳 [BUILD STATUS]: ${message}`);
                    }
                }
            );
        });

        console.log(`✅ Image ${imageName} built successfully via Dockerode.`);
        return;

    } catch (error) {
        console.error(`❌ Dockerode build failed: ${error.message}`);
        console.log(`⚠️ Falling back to Docker CLI build...`);

        // Fallback to CLI build
        return new Promise((resolve, reject) => {
            console.log(`🏗️ Building Docker image via CLI from: ${projectRoot}`);
            const buildProcess = exec(`docker build -t ${imageName} .`, { cwd: projectRoot });

            buildProcess.stdout.on('data', (data) => {
                console.log(`🐳 [CLI BUILD]: ${data.trim()}`);
            });

            buildProcess.stderr.on('data', (data) => {
                console.error(`⚠️ [CLI BUILD]: ${data.trim()}`);
            });

            buildProcess.on('close', (code) => {
                if (code === 0) {
                    console.log(`✅ Image ${imageName} built successfully via CLI.`);
                    resolve();
                } else {
                    console.error(`❌ CLI build failed with code ${code}`);
                    reject(new Error(`Docker build failed with code ${code}`));
                }
            });
        });
    }
}