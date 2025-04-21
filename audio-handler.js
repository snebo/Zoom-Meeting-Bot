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
                // temperature: 0.0,
                // prompt: index > 0 ? "Continuing transcription of the previous audio segment." :
                //     "The following is a clear recording of a meeting conversation."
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
        const originalPath = fs.realpathSync(audioFile);
        const firstSegmentPath = fs.realpathSync(audioSegments[0]);

        if (originalPath !== firstSegmentPath) {
            for (const segment of audioSegments) {
                try {
                    await fs.promises.unlink(segment);
                } catch (e) {
                    console.warn(`Could not delete temporary file: ${segment}`, e);
                }
            }

            // try {
            //     await fs.promises.rm(tmpDir, { recursive: true, force: true });
            // } catch (e) {
            //     console.warn(`Could not delete temporary directory: ${tmpDir}`, e);
            // }
        }


        return completeTranscription;
    } catch (error) {
        console.error(`Transcription error: ${error.message}`);
        throw error;
    }
}