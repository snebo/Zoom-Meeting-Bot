// store the meeting data
const registry = {
    "Qlip_Bot1234": {
        status: 'running',
        message: 'Container started successfully',
        config: {
            display_name: 'Qlip_bot',
            join_url: 'https://example.com/join',
            meeting_id: '123456789',
            password: 'password123',
            zak_token: 'zak_token_example'
        }
    }
};

export function save(metadata) {
    registry[metadata.name] = metadata;
}

export function get(metadata_name) {
    return registry[metadata_name];
}

export function update(metadata_name, metadata) {
    if (registry[metadata_name]) {
        registry[metadata_name] = { ...registry[metadata_name], ...metadata };
    } else {
        throw new Error(`Meeting ${metadata_name} not found`);
    }
}
export function remove(metadata_name) {
    if (registry[metadata_name]) {
        delete registry[metadata_name];
    } else {
        throw new Error(`Meeting ${metadata_name} not found`);
    }
}

