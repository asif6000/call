import { ValidationError } from "../../lib/errors";

export interface WavMetadata {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationSeconds: number;
  dataSize: number;
}

/** Parse a PCM RIFF/WAVE file. Throws for malformed or non-PCM audio. */
export function parseWav(buffer: Buffer): WavMetadata {
  if (buffer.length < 44) {
    throw new ValidationError("Audio validation failed: file is too small");
  }
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    throw new ValidationError("Audio validation failed: not a RIFF/WAVE file");
  }

  let offset = 12;
  let sampleRate = 0;
  let channels = 0;
  let bitsPerSample = 0;
  let byteRate = 0;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;

    if (chunkId === "fmt ") {
      const audioFormat = buffer.readUInt16LE(dataStart);
      channels = buffer.readUInt16LE(dataStart + 2);
      sampleRate = buffer.readUInt32LE(dataStart + 4);
      byteRate = buffer.readUInt32LE(dataStart + 8);
      bitsPerSample = buffer.readUInt16LE(dataStart + 14);
      if (audioFormat !== 1) {
        throw new ValidationError(
          "Audio validation failed: only uncompressed PCM WAV is supported",
        );
      }
    } else if (chunkId === "data") {
      dataSize = Math.min(chunkSize, buffer.length - dataStart);
      break;
    }

    offset = dataStart + chunkSize + (chunkSize % 2);
  }

  if (!sampleRate || !channels || !byteRate || !dataSize) {
    throw new ValidationError("Audio validation failed: missing WAV chunks");
  }

  return {
    sampleRate,
    channels,
    bitsPerSample,
    dataSize,
    durationSeconds: Number((dataSize / byteRate).toFixed(2)),
  };
}

/** Build a 16-bit mono PCM WAV file. */
export function buildWav(
  samples: Int16Array,
  sampleRate: number,
): Buffer {
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i += 1) {
    buffer.writeInt16LE(samples[i], 44 + i * 2);
  }
  return buffer;
}

/**
 * Development-only audible placeholder. It produces a gentle two-tone pattern,
 * not speech, and is always labelled as mock audio by the provider/UI.
 */
export function buildMockSpeech(durationSeconds: number, sampleRate = 8000): Buffer {
  const duration = Math.min(Math.max(durationSeconds, 1), 30);
  const totalSamples = Math.floor(duration * sampleRate);
  const samples = new Int16Array(totalSamples);
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const cycle = t % 1.6;
    let value = 0;
    if (cycle < 0.35) {
      value = Math.sin(2 * Math.PI * 520 * t) * 0.12;
    } else if (cycle > 0.55 && cycle < 0.9) {
      value = Math.sin(2 * Math.PI * 660 * t) * 0.12;
    }
    samples[i] = Math.round(value * 32767);
  }
  return buildWav(samples, sampleRate);
}
