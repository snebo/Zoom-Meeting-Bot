// main entry point for the server

import cors from 'cors';
import express, { json, urlencoded } from 'express';
import routes from './src/routes/botRoutes.js'; // import routes from botRoutes.js

import * as fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getFile, transcribeAudio } from './audio-handler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(json()); // for parsing application/json

app.set('trust proxy', ['loopback', 'linklocal', 'uniquelocal']); // trust only local addresses

// setup CORS
app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// app.use((req, res, next) => {
//     res.header("Access-Control-Allow-Origin", "*"); // Allow all origins
//     res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS"); // Allow specific methods
//     res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept,ngrok-skip-browser-warning");
// })

// setup middleware
app.use(urlencoded({ extended: true })); // for parsing application/x-www-form-urlencoded

// setup routes
app.use('/api', routes);
app.get('/', (req, res) => {
    res.send('Welcome to the Qlip Recording API!');
});

// app.get('/audio-transcribe', async (req, res) => {
//     try {
//         const fileName = 'Qlip_example.pcm';
//         const audioFilePath = path.join(__dirname, 'out');
//         const result = await getFile(audioFilePath, fileName);

//         console.log(`filepath: ${result}`)
//         const transciption = await transcribeAudio(result);
//         res.json({
//             captions: transciption,
//             audioFile: result
//         })
//     } catch (error) {
//         console.error(error);
//         res.status(500).json({ error: 'Error processing audio file' });
//     }
// })

// setup error handling middleware
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).send('Something broke!');
});

// start server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
