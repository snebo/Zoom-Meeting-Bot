import { startContainer } from "../../containerControler.js";

export async function joinZoomMeeting(container_name) {
    const started = await startContainer(container_name);
    return started;
}