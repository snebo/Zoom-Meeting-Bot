// zoom data collector class
const ZOOM = require('@zoom/appssdk')
const fs = require('fs')
const path = require('path')
class ZoomDataCollector {
    constructor() {
        this.participants = new Map()
        this.captions = []
        this.isRecording = false;
    }
    //initilize the zoom client
    async initialize(config) {
        try {
            this.client = new ZOOM.Client();
            // handle meeting events
            this.client.on('participant-joined', this.handleParticipantJoined.bind(this))
            this.client.on('participant-left', this.handleParticipantLeft.bind(this))
            this.client.on('closed-caption-received', this.handleCaptions.bind(this))

            // connect to the meeting
            await this.client.join({
                meetinNumber: config.meeting_id,
                password: config.password,
                userName: config.display_name,
            });
            console.log('Successfully connected to zoom meeting')
        } catch (err) {
            console.error('failed to initilize the zoom client', err)
            throw err;
        }
    }
    handleParticipantJoined(participant) {
        this.participants.set(participant.userId, {
            name: participant.userName,
            joinTime: new Date().toISOString(),
            isHost: participant.isHost,
            activities: []
        })
        this.saveParticipantData()
    }
    handleParticipantLeft(participant) {
        const participantData = this.participants.get(participant.userId)
        if (participantData) {
            participantData.leaveTime = new Date().toISOString()
            this.saveParticipantData()
        }
    }
    handleCaptions(caption) {
        const captionData = {
            timestamp: new Date().toISOString(),
            speakerName: caption.speakerName,
            text: caption.text
        };
        this.captions.push(captionData)
        this.saveCaptionData()
    }
    saveParticipantData() {
        const participantsArray = Array.from(this.participants.values())
        fs.writeFileSync(
            path.join(__dirname, 'meeting-data', 'participants.json'),
            JSON.stringify(participantsArray, null, 2)
        );
    }
    saveCaptionData() {
        fs.writeFileSync(
            path.join(__dirname, 'meeting-data', 'captions.json'),
            JSON.stringify(this.captions, null, 2)
        )
    }

}

module.exports = ZoomDataCollector