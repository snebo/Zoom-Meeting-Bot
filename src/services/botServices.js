import { startContainer } from "../../containerControler.js";

// export async function joinZoomMeeting(container_name) {
//     // return dummy data for now
//     return ({
//         name: container_name,
//         status: 'running',
//         message: 'Container started successfully',
//         config: {
//             display_name: container_name,
//             join_url: 'https://example.com/join',
//             meeting_id: '123456789',
//             password: 'password123',
//             zak_token: 'zak_token_example'
//         }
//     })
// }

export async function joinZoomMeeting(container_name) {
    const started = await startContainer(container_name);
    return started;
}