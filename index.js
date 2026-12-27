// Entry point. APP_MODE=live runs the real bot; anything else is the demo,
// which needs no Zoom, Docker or OpenAI.
import 'dotenv/config';

const mode = process.env.APP_MODE === 'live' ? 'live' : 'demo';
// Loaded on demand so the demo never imports the Docker or OpenAI code.
const { createApp } = await import(`./src/${mode}/app.js`);

const port = process.env.PORT || 5000;
createApp().listen(port, () => console.log(`Server running in ${mode} mode on port ${port}`));
