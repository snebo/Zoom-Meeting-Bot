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


// Container details
// id: containerInfo.Id,
//     name: containerInfo.Name.replace('/', ''),
//         status: containerInfo.State.Status,
//             created: containerInfo.Created,
//                 hostPort: containerInfo.NetworkSettings.Ports['3000/tcp'] ?
//                     containerInfo.NetworkSettings.Ports['3000/tcp'][0].HostPort : null,

//                     config: {
//     display_name: '', // Bot's display name in the meeting
//         join_url: '',     // Meeting join URL
//             meeting_id: '',   // Zoom meeting ID
//                 password: '',     // Meeting password
//         },

// meeting: {
//     status: 'connecting', // connecting, connected, ended, failed
//         start_time: null,      // When the bot joined
//             end_time: null,        // TODO: When the meeting ended or bot left
//         },
// participants: {
//     host: {
//         id: null,
//             name: '',
//                 email: '',
//             },
//     total_count: 0,         // Total number of participants
//         list: [],               // Array of all participants {id, name, role}
//         },
// content: {
//     captions: [],           // Array of caption objects {time, speaker, text}
//         },
// logs: {
//     log_path: '',           // Path to log file
//         },

