const path = require('path');
const fs = require('fs/promises');
const fileS = require('fs');
const WavConverter = require('./wav-converter');
const OpenAI = require('openai')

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
const openai = new OpenAI({ apiKey: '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' })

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
    console.log(transcription.text)
    return (transcription.text)
}

async function main() {
    const result = await getFile(audioFilePath, fileName);
    console.log(result);
    // const converter = new WavConverter({
    //     inputSampleRate: 33000,
    //     sampleRate: 33000,        // Desired output sample rate
    //     bitsPerSample: 16,
    //     channels: 1
    // })
    // try {
    //     const numChunks = await converter.splitAndConvertPCM(
    //         result,
    //         path.join(audioFilePath, 'output_file'),
    //         400 // chunk size in seconds
    //     );
    //     console.log(`Successfully created ${numChunks} WAV files`);
    // } catch (error) {
    //     console.error(error);
    // }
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