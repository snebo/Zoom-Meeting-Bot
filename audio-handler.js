import { exec } from 'child_process';
import * as fs from 'fs';
import { createReadStream, existsSync, fstatSync, mkdirSync, readdirSync, statSync } from 'fs';
import { readdir } from 'fs/promises';
import OpenAI from 'openai';
import path, { join } from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { AudioProcessor } from './wav-converter.js';
const exeAsync = promisify(exec)

import dotenv from 'dotenv';
dotenv.config();

// const __filename = fileURLToPath(import.meta.url);
// const __dirname = path.dirname(__filename);

// const fileName = 'Tuesday-Bot_Tue Feb 04 2025 06:43:41 GMT+0100 (West Africa Standard Time)_audio_rec.pcm';
// const audioFilePath = join(__dirname, 'out');

export async function getFile(filePath, item) {
    try {
        const files = await readdir(filePath);
        for (const filename of files) {
            if (filename === item) {
                console.log("found file");
                return join(filePath, filename);
            }
        }
        return "file not found";
    } catch (err) {
        console.error(err);
        return null;
    }
}
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// export async function convertPcmToWav(audiofile, newFileName) {
//     const converter = new AudioProcessor({
//         inputSampleRate: 33000,
//         sampleRate: 33000,        // Desired output sample rate
//         bitsPerSample: 16,
//         channels: 1
//     })
//     try {
//         const numChunks = await converter.splitAndConvertPCM(
//             audiofile,
//             newFileName,
//             600 // chunk size in seconds
//         );
//         console.log(`Successfully created ${numChunks} WAV files`);
//     } catch (error) {
//         console.error(error);
//     }
// }

// async function transcribeAudio(audiofile) {
//     const transcription = await openai.audio.transcriptions.create({
//         file: fileS.createReadStream(audiofile),
//         model: "whisper-1",
//     })
//     // console.log(transcription.text)
//     return (transcription.text)
// }

// async function main() {
//     const result = await getFile(audioFilePath, fileName);
//     console.log(result);
//     const audiofile = await getFile(audioFilePath, 'output_file_0.wav')

//     const transcription = await openai.audio.transcriptions.create({
//         file: createReadStream(audiofile),
//         model: "whisper-1",
//     })
//     console.log(transcription.text)
// }

// /**
//  * Transcribes audio using OpenAI's Whisper model with improved handling
//  * for longer files and reduced ghost translations
//  * 
//  * @param {string} audioFile - Path to the audio file
//  * @return {Promise<string>} The transcription text
//  */
// export async function transcribeAudio(audioFile) {
//     try {
//         // check file size
//         const stats = statSync(audioFile);
//         const fileSizeInBytes = stats.size;
//         const fileSizeInMegabytes = fileSizeInBytes / (1024 * 1024);

//         if (fileSizeInMegabytes > 25) {
//             console.log("File is too large, splitting into chunks");
//             return await splitAndTranscribe(audioFile);
//         }
//         else {
//             return await directTranscribe(audioFile);
//         }
//     } catch (err) {
//         console.error("Error reading file size:", err);
//         throw new Error("Failed to read file size");
//     }
// }

export async function transcribeAudio(audioFile) {
    try {
        const processor = new AudioProcessor();
        console.log("dirname: ", path.dirname(audioFile))
        const tmpDir = path.join(path.dirname(audioFile), 'tmp_audio');

        // Process audio file - converts if needed and splits large files
        const audioSegments = await processor.prepareAudioForTranscription(
            audioFile,
            tmpDir,
            600 // 10 minutes max per segment
        );

        console.log(`Processing ${audioSegments.length} audio segments`);

        // Transcribe each segment
        const transcriptionPromises = audioSegments.map(async (segment, index) => {
            console.log(`Transcribing segment ${index + 1}/${audioSegments.length}`);

            const transcription = await openai.audio.transcriptions.create({
                file: fs.createReadStream(segment),
                model: "whisper-1",
                language: "en",
                temperature: 0.0,
                prompt: index > 0 ? "Continuing transcription of the previous audio segment." :
                    "The following is a clear recording of a meeting conversation."
            });

            return { index, text: transcription.text };
        });

        // Combine all transcriptions
        const transcriptionResults = await Promise.all(transcriptionPromises);
        const completeTranscription = transcriptionResults
            .sort((a, b) => a.index - b.index)
            .map(result => result.text)
            .join(' ');

        // Clean up temporary files if they were created
        if (audioFile !== audioSegments[0]) {
            for (const segment of audioSegments) {
                try {
                    await fs.unlink(segment);
                } catch (e) {
                    console.warn(`Could not delete temporary file: ${segment}`);
                }
            }

            try {
                await fs.rmdir(tmpDir);
            } catch (e) {
                console.warn(`Could not delete temporary directory: ${tmpDir}`);
            }
        }

        return completeTranscription;
    } catch (error) {
        console.error(`Transcription error: ${error.message}`);
        throw error;
    }
}

// async function directTranscribe(audioFile) {
//     const transcription = await openai.audio.transcriptions.create({
//         file: createReadStream(audioFile),
//         model: "whisper-1",
//         language: "en",
//         temperature: 0.0,
//         prompt: "The following is a clear recording of a meeting conversation"
//     });
//     return transcription.text;
// }

// async function splitAndTranscribe(audioFile) {
//     const tempDir = path.join(path.dirname(audioFile), 'temp_segments');

//     if (!existsSync(tempDir)) {
//         mkdirSync(tempDir, { recursive: true });
//     }

//     try {
//         const baseFileName = path.basename(audioFile, path.extname(audioFile));
//         const outputPattern = path.join(tempDir, `${baseFileName}_%03d${path.extname(audioFile)}`);

//         await exeAsync(`ffmpeg -i ${audioFile} -f segment -segment_time 600 -c copy ${outputPattern}`);

//         //get all the files in the temp directory
//         const segmentFiles = readdirSync(tempDir).filter(file => file.startsWith(baseFileName).sort().map(file => path.join(tempDir, file)));
//         console.log(`splitting audio into ${segmentFiles.length} segments`);

//         const transcribePromises = segmentFiles.map(async (segmentFiles) => {
//             const segmentText = await directTranscribe(segmentFiles);
//             return { index, text: segmentText };
//         })

//         // wait for all transcriptions
//         const transcriptionResults = await Promise.all(transcribePromises);

//         const fullTranscription = transcriptionResults.sort((a, b) => a.index - b.index).map(result => result.text).join(' ');

//         segmentFiles.forEach(file => {
//             fs.unlinkSync(file); // delete the segment file
//         });
//         fs.rmdirSync(tempDir); // delete the temp directory
//         return fullTranscription;
//     } catch (err) {
//         console.error("Error during audio splitting and transcription:", err);
//         if (fs.existsSync(tempDir)) {
//             fs.rmSync(tempDir, { recursive: true, force: true });
//         }

//         throw err;
//     }
// }
