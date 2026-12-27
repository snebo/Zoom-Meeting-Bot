# Zoom Meeting Bot

A headless bot that joins a Zoom meeting with the Meeting SDK for Linux, notes who joins, records the audio and transcribes it with OpenAI Whisper. A Node/Express API starts one Docker container per meeting.

The C++ bot is built on Zoom's Linux Meeting SDK sample code (MIT, see `LICENSE.md`).

**Try the demo:** https://qlip-meeting-bot-demo.vercel.app (simulated; the first visit can take a minute while the server wakes)

Demo API: https://zoom-meeting-bot-j51o.onrender.com/healthz

![The demo after a simulated meeting: attendance and transcript](docs/demo.png)

## Demo mode

The demo needs no Zoom account, Docker or API keys. **It is a simulation:** meetings, people and transcripts are scripted and nothing connects to Zoom. The scripted log lines go through the same parser (`src/meeting-tracker.js`) that reads a real bot container's output.

```bash
npm install
npm start                                   # API on http://localhost:5000

# in a second terminal
cd web
API_URL=http://localhost:5000 npm run build
npx serve dist                              # the web page
```

| Method | Path | Body / result |
| --- | --- | --- |
| `GET` | `/api/demo/scenarios` | the meetings you can pick |
| `POST` | `/api/join-meeting` | `{ "scenario_id": "standup", "display_name": "Qlip bot" }` |
| `GET` | `/api/meeting/:name` | status, participants, bot log, and the transcript once the meeting has ended |

Demo meetings live in memory and are lost when the server restarts.

## Deploy the demo

**API on Render:** New > Blueprint, then choose this repository. `render.yaml` creates a free web service in demo mode. Free services sleep when idle, so the first visit can take about a minute.

**Page on Vercel:** import the repository, set the root directory to `web`, and add the environment variable `API_URL` with the Render address. Redeploy after changing it.

## Live mode (the real bot)

Live mode needs a Linux (or WSL) machine with Docker, so it does not run on Render's or Vercel's free plans. It also needs a Zoom Meeting SDK app and an OpenAI API key.

1. Copy `sample.config.toml` to `config.toml` and fill in the SDK client ID and secret.
2. Build the bot image: `docker compose build`
3. Create `.env`:

   ```
   APP_MODE=live
   API_KEY=a-long-random-string
   OPENAI_API_KEY=...
   # only needed when join requests send a Zoom refresh_token
   ZOOM_CLIENT_ID=...
   ZOOM_CLIENT_SECRET=...
   ```

4. `npm install && npm start`

Every `/api` request must send the key:

```bash
curl -X POST http://localhost:5000/api/join-meeting \
  -H "x-api-key: $API_KEY" -H "Content-Type: application/json" \
  -d '{"display_name":"Qlip bot","join_url":"https://zoom.us/j/123456789"}'

curl -H "x-api-key: $API_KEY" http://localhost:5000/api/meetings
```

The server will not start in live mode without `API_KEY`.

## Limitations

- The bot records people joining, not leaving.
- Transcription starts after the meeting ends, not while it is running.
- Meeting data is kept in memory and audio files are stored unencrypted on the server.
- All meetings share one `config.toml`, so two join requests sent at the same moment can interfere.
- Only record people who have agreed to be recorded.

## Tests

```bash
npm test
```
