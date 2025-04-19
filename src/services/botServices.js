
export async function joinZoomMeeting(container_name) {
    // this would initilize an instance of docker

    // return dummy data for now
    return ({
        name: container_name,
        status: 'running',
        message: 'Container started successfully',
        config: {
            display_name: container_name,
            join_url: 'https://example.com/join',
            meeting_id: '123456789',
            password: 'password123',
            zak_token: 'zak_token_example'
        }
    })
}