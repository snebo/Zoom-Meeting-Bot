// handles processing -> converting -> chunking
// returns an array of files (paths) that would be transcribed


import * as basic_fs from 'fs';
import fs from 'fs/promises';
import path from 'path';

// other formats conversion
import { exec } from 'child_process';
import { promisify } from 'util';

export class AudioProcessor {
    constructor(options = {}) {
        this.sampleRate = options.sampleRate || 44100;
        this.bitsPerSample = options.bitsPerSample || 16;
        this.channels = options.channels || 1;
        this.inputSampleRate = options.inputSampleRate || this.sampleRate;
        this.blockAlign = (this.bitsPerSample / 8) * this.channels;
        this.byteRate = this.sampleRate * this.blockAlign;
    }

    /**
     * Process an audio file for transcription
     * - Converts PCM to WAV if needed
     * - Splits into smaller chunks if needed for Whisper
     * @param {string} inputPath - Input audio file path
     * @param {string} outputDir - Directory for output files
     * @param {number} maxChunkSizeInSeconds - Maximum chunk size for Whisper
     * @returns {Promise<string[]>} Array of WAV file paths ready for transcription
     */
    async prepareAudioForTranscription(inputPath, outputDir, maxChunkSizeInSeconds = 300) {
        try {
            const fileExt = path.extname(inputPath).toLowerCase(); // get the extension
            const baseName = path.basename(inputPath, fileExt); // add the extension to the file name
            const outputPrefix = path.join(outputDir, baseName); // filepath_/basename.ext

            // Create output directory if it doesn't exist
            if (!basic_fs.existsSync(outputDir)) {
                await fs.mkdir(outputDir, { recursive: true });
            }

            // Handle different input formats
            if (fileExt === '.pcm') {
                // PCM needs conversion to WAV
                return this.processRawPCM(inputPath, outputPrefix, maxChunkSizeInSeconds);
            } else if (['.wav', '.mp3', '.m4a', '.mp4', '.mpeg', '.mpga', '.webm'].includes(fileExt)) {
                // Already in a format compatible with Whisper - might need splitting
                return this.processSupportedAudio(inputPath, outputPrefix, maxChunkSizeInSeconds);
            } else {
                throw new Error(`Unsupported audio format: ${fileExt}`);
            }
        } catch (error) {
            throw new Error(`Error preparing audio: ${error.message}`);
        }
    }

    /**
     * Process raw PCM files - convert to WAV and split if needed
     */
    async processRawPCM(inputPath, outputPrefix, maxChunkSizeInSeconds) {
        // check if input path exists
        if (!basic_fs.existsSync(inputPath)) {
            throw new Error(`File not found: ${inputPath}`);
        }

        const pcmData = await fs.readFile(inputPath); // read the contents of the file
        const fileSizeInMB = pcmData.length / (1024 * 1024);

        // If the file is small enough, just convert the whole thing
        if (fileSizeInMB <= 24) { // 25 is the limit of whisper
            const wavData = this.createWavBuffer(pcmData); // format the buffer
            const outputPath = `${outputPrefix}.wav`; // place the file in filename.wav
            await fs.writeFile(outputPath, wavData);
            return [outputPath]; // return an array with just one item (this is because of transcription)
        }

        // Otherwise, split and convert
        // Calculate chunk size in bytes based on input sample rate
        const bytesPerSecond = this.inputSampleRate * this.blockAlign;
        const chunkSize = bytesPerSecond * maxChunkSizeInSeconds;

        // Split into chunks
        const outputFiles = [];
        for (let i = 0, offset = 0; offset < pcmData.length; i++, offset += chunkSize) {
            const chunk = pcmData.slice(offset, offset + chunkSize);

            // Resample if needed
            const processedChunk = this.inputSampleRate !== this.sampleRate
                ? this.resamplePCM(chunk)
                : chunk;

            const wavData = this.createWavBuffer(processedChunk);
            const chunkPath = `${outputPrefix}_${i.toString().padStart(3, '0')}.wav`;
            await fs.writeFile(chunkPath, wavData);
            outputFiles.push(chunkPath);
        }

        return outputFiles;
    }

    /**
     * Process audio files already in a supported format, splitting if needed
     */
    async processSupportedAudio(inputPath, outputPrefix, maxChunkSizeInSeconds) {
        const stats = basic_fs.statSync(inputPath);
        const fileSizeInMB = stats.size / (1024 * 1024);

        // If file is small enough for Whisper, just return its path
        if (fileSizeInMB <= 24) {
            return [inputPath];
        }

        // For larger files, use ffmpeg to split
        const execAsync = promisify(exec);

        const outputPattern = `${outputPrefix}_%03d${path.extname(inputPath)}`;

        await execAsync(
            `ffmpeg -i "${inputPath}" -f segment -segment_time ${maxChunkSizeInSeconds} -c copy "${outputPattern}"`
        );

        // Get generated files
        const outputDir = path.dirname(outputPrefix);
        const fileBase = path.basename(outputPrefix);
        const files = await fs.readdir(outputDir);

        return files
            .filter(file => file.startsWith(fileBase + '_'))
            .sort()
            .map(file => path.join(outputDir, file));
    }

    /**
     * Resample PCM data to match desired sample rate
     */
    resamplePCM(pcmData) {
        // Simple linear interpolation resampling
        const ratio = this.inputSampleRate / this.sampleRate;
        const samplesPerChannel = Math.floor(pcmData.length / (this.bitsPerSample / 8) / this.channels);
        const newLength = Math.floor(samplesPerChannel / ratio) * (this.bitsPerSample / 8) * this.channels;
        const result = Buffer.alloc(newLength);

        for (let i = 0; i < newLength; i += 2) {  // Assuming 16-bit samples
            const position = i * ratio;
            const index = Math.floor(position);
            const fraction = position - index;

            // Read two adjacent samples
            const sample1 = pcmData.readInt16LE(index & ~1);  // Align to even boundary
            const sample2 = pcmData.readInt16LE(Math.min((index & ~1) + 2, pcmData.length - 2));

            // Interpolate
            const interpolatedValue = Math.round(sample1 * (1 - fraction) + sample2 * fraction);
            result.writeInt16LE(interpolatedValue, i);
        }

        return result;
    }

    /**
     * Create a WAV buffer from PCM data
     */
    createWavBuffer(pcmData) {
        const wavHeader = Buffer.alloc(44);

        // RIFF chunk descriptor
        wavHeader.write('RIFF', 0);
        wavHeader.writeUInt32LE(36 + pcmData.length, 4);
        wavHeader.write('WAVE', 8);

        // Format chunk
        wavHeader.write('fmt ', 12);
        wavHeader.writeUInt32LE(16, 16);
        wavHeader.writeUInt16LE(1, 20);
        wavHeader.writeUInt16LE(this.channels, 22);
        wavHeader.writeUInt32LE(this.sampleRate, 24);
        wavHeader.writeUInt32LE(this.byteRate, 28);
        wavHeader.writeUInt16LE(this.blockAlign, 32);
        wavHeader.writeUInt16LE(this.bitsPerSample, 34);

        // Data chunk
        wavHeader.write('data', 36);
        wavHeader.writeUInt32LE(pcmData.length, 40);

        return Buffer.concat([wavHeader, pcmData]);
    }
}