const path = require('path');
const fs = require('fs/promises');
const fileS = require('fs');
const WavConverter = require('./wav-converter');
const OpenAI = require('openai')
require('dotenv').config();

const fileName = 'Tuesday-Bot_Tue Feb 04 2025 06:43:41 GMT+0100 (West Africa Standard Time)_audio_rec.pcm';
const audioFilePath = path.join(__dirname, 'out');

async function getFile(filePath, item) {
    try {
        const files = await fs.readdir(filePath);
        for (const filename of files) {
            if (filename === item) {
                console.log("found file");
                return path.join(filePath, filename);
            }
        }
        return "file not found";
    } catch (err) {
        console.error(err);
        return null;
    }
}
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

async function convertPcmToWav(audiofile, newFileName) {
    const converter = new WavConverter({
        inputSampleRate: 33000,
        sampleRate: 33000,        // Desired output sample rate
        bitsPerSample: 16,
        channels: 1
    })
    try {
        const numChunks = await converter.splitAndConvertPCM(
            audiofile,
            newFileName,
            600 // chunk size in seconds
        );
        console.log(`Successfully created ${numChunks} WAV files`);
    } catch (error) {
        console.error(error);
    }
}

async function transcribeAudio(audiofile) {
    const transcription = await openai.audio.transcriptions.create({
        file: fileS.createReadStream(audiofile),
        model: "whisper-1",
    })
    // console.log(transcription.text)
    return (transcription.text)
}

async function main() {
    const result = await getFile(audioFilePath, fileName);
    console.log(result);
    const audiofile = await getFile(audioFilePath, 'output_file_0.wav')

    const transcription = await openai.audio.transcriptions.create({
        file: fileS.createReadStream(audiofile),
        model: "whisper-1",
    })
    console.log(transcription.text)
}

// main()
module.exports = {
    getFile,
    audioFilePath,
    convertPcmToWav,
    transcribeAudio
}