# API Documentation

## Authentication

All API endpoints require JWT authentication via Bearer token in the Authorization header.

## Rate Limits

- 30 requests per IP per 15 minutes
- 20 requests per hour for configuration endpoints

## Endpoints

### 1. Join Meeting

```
POST /join-meeting
```

Join a new Zoom meeting.

**Request Body:**

```json
{
	"display_name": "string",
	"join_url": "string",
	"meeting_id": "string", //optional
	"meeting_password": "string" //optional
}
```

**Response:**

```json
{
	"ok": true,
	"message": "string",
	"containerName": "string",
	"meetingId": "string",
	"collectorStatus": "string"
}
```

### 2. Get Configuration

```
GET /config
```

Retrieve current bot configuration.

**Response:**

```json
{
	"display-name": "string",
	"join-url": "string",
	"meeting-id": "string"
}
```

### 3. Get Meeting Data

```
GET /meeting/:meetingId/data
```

Retrieve data for a specific meeting.

**Response:**

```json
{
	"meetingId": "string",
	"status": "string",
	"metrics": {
		"participantCount": "number",
		"captionCount": "number",
		"eventCount": "number"
	},
	"participants": [],
	"recentCaptions": []
}
```

### 4. Get Active Meetings

```
GET /meetings
```

List all active meetings.

**Response:**

```json
{
	"totalMeetings": "number",
	"timestamp": "string",
	"meetings": []
}
```
