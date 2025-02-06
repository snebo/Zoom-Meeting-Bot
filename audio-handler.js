const path = require('path');
const fs = require('fs/promises');
const WavConverter = require('./wav-converter');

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


(async () => {
    const result = await getFile(audioFilePath, fileName);
    console.log(result);
    const converter = new WavConverter({
        inputSampleRate: 33000,
        sampleRate: 33000,        // Desired output sample rate
        bitsPerSample: 16,
        channels: 1
    })
    try {
        const numChunks = await converter.splitAndConvertPCM(
            result,
            path.join(audioFilePath, 'output_file'),
            400 // chunk size in seconds
        );
        console.log(`Successfully created ${numChunks} WAV files`);
    } catch (error) {
        console.error(error);
    }
})();