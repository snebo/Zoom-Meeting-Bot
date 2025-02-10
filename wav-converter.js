const fs = require('fs').promises;
const basic_fs = require('fs')

class WavConverter {
    constructor(options = {}) {
        this.sampleRate = options.sampleRate || 44100;
        this.bitsPerSample = options.bitsPerSample || 16;
        this.channels = options.channels || 1;
        this.inputSampleRate = options.inputSampleRate || this.sampleRate; // New parameter
        this.blockAlign = (this.bitsPerSample / 8) * this.channels;
        this.byteRate = this.sampleRate * this.blockAlign;
    }

    async splitAndConvertPCM(inputPath, outputPrefix, chunkSizeInSeconds = 10) {
        try {
            // Read the PCM file
            if (!basic_fs.existsSync(inputPath)) {
                return 0;
            }
            const pcmData = await fs.readFile(inputPath);

            // Calculate chunk size in bytes based on input sample rate
            const bytesPerSecond = this.inputSampleRate * this.blockAlign;
            const chunkSize = bytesPerSecond * chunkSizeInSeconds;

            // Split into chunks
            const chunks = [];
            for (let i = 0; i < pcmData.length; i += chunkSize) {
                chunks.push(pcmData.slice(i, i + chunkSize));
            }

            // Convert each chunk to WAV
            for (let i = 0; i < chunks.length; i++) {
                // If input and output sample rates differ, perform resampling
                const processedChunk = this.inputSampleRate !== this.sampleRate
                    ? this.resamplePCM(chunks[i])
                    : chunks[i];

                const wavData = this.createWavBuffer(processedChunk);
                await fs.writeFile(`${outputPrefix}_${i}.wav`, wavData);
            }

            return chunks.length;
        } catch (error) {
            throw new Error(`Error processing PCM file: ${error.message}`);
        }
    }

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
        wavHeader.writeUInt32LE(this.sampleRate, 24);  // Using output sample rate
        wavHeader.writeUInt32LE(this.byteRate, 28);
        wavHeader.writeUInt16LE(this.blockAlign, 32);
        wavHeader.writeUInt16LE(this.bitsPerSample, 34);

        // Data chunk
        wavHeader.write('data', 36);
        wavHeader.writeUInt32LE(pcmData.length, 40);

        return Buffer.concat([wavHeader, pcmData]);
    }
}
module.exports = WavConverter