const createRegistry = () => {
    // TODO: data is not consistent accross saves and uses
    const registry = {
        "Qlip_Bot1234": {
            status: 'running',
            message: 'Container started successfully',
            config: {
                display_name: 'Qlip_bot',
                join_url: 'https://example.com/join',
                meeting_id: '123456789',
                password: 'password123',
            }
        }
    };

    return {
        save(metadata) {
            registry[metadata.name] = metadata;
        },

        get(metadata_name) {
            return registry[metadata_name];
        },
        getAll() {
            return registry;
        },
        update(metadata_name, metadata) {
            if (registry[metadata_name]) {
                registry[metadata_name] = { ...registry[metadata_name], ...metadata };
            } else {
                throw new Error(`Meeting ${metadata_name} not found`);
            }
        },
        remove(metadata_name) {
            if (registry[metadata_name]) {
                delete registry[metadata_name];
            } else {
                throw new Error(`Meeting ${metadata_name} not found`);
            }
        }
    }
}

export const registry = createRegistry();
