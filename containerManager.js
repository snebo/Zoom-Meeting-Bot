// containerManager.js
const Docker = require('dockerode');
const docker = new Docker({ socketPath: '/var/run/docker.sock' });

class ContainerManager {
    /**
     * Create and start a new worker container.
     * @param {Object} configEnv - An object where keys/values represent environment variables.
     * @returns {Promise<Object>} - Returns the Docker container instance.
     */
    async createWorkerContainer(configEnv) {
        try {
            // Create a unique container name
            const containerName = `zoom-bot-${Date.now()}`;
            const container = await docker.createContainer({
                Image: 'zoom-bot-image', // Change this to your bot image name
                name: containerName,
                Env: Object.entries(configEnv).map(([key, value]) => `${key}=${value}`),
                // Uncomment and adjust the following as needed:
                // ExposedPorts: { '3000/tcp': {} },
                // HostConfig: {
                //   PortBindings: { '3000/tcp': [{ HostPort: '3000' }] },
                //   Binds: ['/host/path:/container/path']
                // },
            });
            await container.start();
            console.log(`Worker container started: ${containerName} (${container.id})`);
            return container;
        } catch (err) {
            console.error('Error starting worker container:', err);
            throw err;
        }
    }

    /**
     * Stop and remove a worker container.
     * @param {Object} container - The Docker container instance to stop and remove.
     * @returns {Promise<void>}
     */
    async stopWorkerContainer(container) {
        if (!container) {
            console.error('No container provided for stopping.');
            return;
        }
        try {
            await container.stop();
            await container.remove();
            console.log(`Worker container ${container.id} stopped and removed.`);
        } catch (err) {
            console.error(`Error stopping container ${container.id}:`, err);
            throw err;
        }
    }
}

module.exports = new ContainerManager();
