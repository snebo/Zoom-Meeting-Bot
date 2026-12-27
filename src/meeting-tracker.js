/**
 * Turns the bot's console output into meeting state. The live server feeds it
 * container logs; the demo feeds it a scripted meeting.
 *
 * The bot prints a participant as two lines (see src/Zoom.cpp):
 *   Participant ID: 16778240
 *   Participant name: Ada
 */
export function createMeetingTracker() {
    const state = {
        meeting: { status: 'connecting', start_time: null, end_time: null },
        participants: { total_count: 0, list: [] },
    };
    let pendingId = null;

    return {
        /** Reads one log line and returns what it meant, or null. */
        read(line, at = new Date()) {
            const time = at.toISOString();

            if (line.includes('⏳ connecting to the meeting')) return 'connecting';

            if (line.includes('✅ meeting ended')) {
                if (state.meeting.status === 'ended') return null;
                state.meeting.status = 'ended';
                state.meeting.end_time = time;
                return 'ended';
            }

            const id = line.match(/Participant ID: (\d+)/);
            if (id) {
                pendingId = id[1];
                return null;
            }

            const name = line.match(/Participant name: (.+)/i);
            if (!name || !pendingId) return null;
            const participant = { id: pendingId, name: name[1].trim(), joined_at: time };
            pendingId = null;

            // The first participant listed is the first proof the bot is inside.
            if (state.meeting.status === 'connecting') {
                state.meeting.status = 'connected';
                state.meeting.start_time = time;
            }
            if (state.participants.list.some((p) => p.id === participant.id)) return null;
            state.participants.list.push(participant);
            state.participants.total_count = state.participants.list.length;
            return 'joined';
        },

        snapshot() {
            return structuredClone(state);
        },
    };
}
