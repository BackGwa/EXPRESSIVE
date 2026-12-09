import { round } from "./round";

export const HOP_SECONDS = 0.01;
const WINDOW_SECONDS = 0.04;
const PERIOD_STEP = 0.002;
export const ONSET_DELAY = WINDOW_SECONDS - HOP_SECONDS / 2;

function toDb(level: number): number {
  return level > 0 ? round(20 * Math.log10(level), 1) : -120;
}

function monoSamples(buffer: AudioBuffer, startSample: number, endSample: number): Float32Array {
  const length = endSample - startSample;
  const mono = new Float32Array(length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) mono[i]! += data[startSample + i]! / buffer.numberOfChannels;
  }
  return mono;
}

export function frameEnergies(samples: Float32Array, sampleRate: number): Float32Array {
  const hop = sampleRate * HOP_SECONDS;
  const window = Math.round(sampleRate * WINDOW_SECONDS);
  const count = Math.max(0, Math.floor((samples.length - window) / hop) + 1);
  const energies = new Float32Array(count);
  for (let frame = 0; frame < count; frame++) {
    let sum = 0;
    const offset = Math.round(frame * hop);
    for (let i = 0; i < window; i++) sum += samples[offset + i]! ** 2;
    energies[frame] = Math.sqrt(sum / window);
  }
  return energies;
}

export function onsetStrength(energies: Float32Array): Float32Array {
  const strength = new Float32Array(energies.length);
  for (let i = 1; i < energies.length; i++) {
    const rise = Math.log1p(energies[i]! * 100) - Math.log1p(energies[i - 1]! * 100);
    strength[i] = Math.max(0, rise);
  }
  return strength;
}

function pickOnsets(strength: Float32Array, from: number): number[] {
  const onsets: number[] = [];
  const radius = 8;
  const minGap = Math.round(0.08 / HOP_SECONDS);
  let last = -minGap;
  for (let i = 1; i < strength.length - 1; i++) {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - radius * 3); j <= Math.min(strength.length - 1, i + radius); j++) {
      sum += strength[j]!;
      count += 1;
    }
    const threshold = (sum / count) * 1.6 + 0.02;
    if (strength[i]! > threshold && strength[i]! >= strength[i - 1]! && strength[i]! >= strength[i + 1]! && i - last >= minGap) {
      onsets.push(round(from + i * HOP_SECONDS + ONSET_DELAY));
      last = i;
    }
  }
  return onsets;
}

export interface Tempo {
  bpm: number;
  confidence: number;
  period: number;
  phase: number;
}

function strengthAt(strength: Float32Array, position: number): number {
  const index = Math.floor(position);
  const next = Math.min(strength.length - 1, index + 1);
  return strength[index]! + (strength[next]! - strength[index]!) * (position - index);
}

function fitBeatGrid(strength: Float32Array, lag: number): { period: number; phase: number } {
  let best = { period: lag, phase: 0 };
  let bestScore = -1;
  for (let period = lag - 0.5; period <= lag + 0.5; period += PERIOD_STEP) {
    for (let phase = 0; phase < period; phase++) {
      let sum = 0;
      let count = 0;
      for (let position = phase; position < strength.length; position += period) {
        sum += strengthAt(strength, position);
        count += 1;
      }
      if (sum / count > bestScore) {
        bestScore = sum / count;
        best = { period, phase };
      }
    }
  }
  return best;
}

export function estimateTempo(strength: Float32Array): Tempo | null {
  const minLag = Math.round(60 / 200 / HOP_SECONDS);
  const maxLag = Math.round(60 / 60 / HOP_SECONDS);
  if (strength.length < maxLag * 2) return null;
  let best = 0;
  let bestLag = 0;
  let total = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = lag; i < strength.length; i++) sum += strength[i]! * strength[i - lag]!;
    total += sum;
    if (sum > best) {
      best = sum;
      bestLag = lag;
    }
  }
  if (best === 0) return null;
  const average = total / (maxLag - minLag + 1);
  const { period, phase } = fitBeatGrid(strength, bestLag);
  return { bpm: round(60 / (period * HOP_SECONDS), 1), confidence: round(Math.min(1, (best / average - 1) / 3), 2), period, phase };
}

function beatGrid(tempo: Tempo, frames: number, from: number): number[] {
  const beats: number[] = [];
  for (let position = tempo.phase; position < frames && beats.length < 400; position += tempo.period) beats.push(round(from + position * HOP_SECONDS + ONSET_DELAY));
  return beats;
}

function silences(energies: Float32Array, from: number): Array<{ start: number; end: number }> {
  const result: Array<{ start: number; end: number }> = [];
  let start: number | null = null;
  for (let i = 0; i <= energies.length; i++) {
    const silent = i < energies.length && toDb(energies[i]!) < -50;
    if (silent && start === null) start = i;
    if (!silent && start !== null) {
      if ((i - start) * HOP_SECONDS >= 0.3) result.push({ start: round(from + start * HOP_SECONDS), end: round(from + i * HOP_SECONDS) });
      start = null;
    }
  }
  return result.slice(0, 100);
}

export interface AudioRange {
  samples: Float32Array;
  sampleRate: number;
  channels: number;
  duration: number;
  from: number;
  to: number;
}

export async function loadAudioRange(url: string, input: Record<string, unknown>): Promise<AudioRange> {
  const response = await fetch(url);
  const servedLocally = response.status === 0;
  if (!response.ok && !servedLocally) throw new Error(`Could not read the staged audio (${response.status}).`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength === 0) throw new Error("The staged audio file is empty.");
  const context = new AudioContext();
  let buffer: AudioBuffer;
  try {
    buffer = await context.decodeAudioData(bytes);
  } catch {
    throw new Error("The file has no audio track the panel can decode.");
  } finally {
    void context.close();
  }
  const from = Math.max(0, typeof input.from === "number" ? input.from : 0);
  const to = Math.min(buffer.duration, typeof input.to === "number" ? input.to : buffer.duration);
  if (to <= from) throw new Error(`The range ${from}s to ${to}s is empty; the audio is ${round(buffer.duration)}s long.`);
  const samples = monoSamples(buffer, Math.floor(from * buffer.sampleRate), Math.floor(to * buffer.sampleRate));
  return { samples, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels, duration: buffer.duration, from, to };
}

export async function analyzeAudioFile(url: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { samples, sampleRate, channels, duration, from, to } = await loadAudioRange(url, input);
  const energies = frameEnergies(samples, sampleRate);
  const resolution = typeof input.resolution === "number" ? Math.min(400, Math.max(20, input.resolution)) : 120;
  const bucket = Math.max(1, Math.ceil(energies.length / resolution));
  const envelope: Array<{ time: number; db: number }> = [];
  for (let i = 0; i < energies.length; i += bucket) {
    let peak = 0;
    for (let j = i; j < Math.min(energies.length, i + bucket); j++) peak = Math.max(peak, energies[j]!);
    envelope.push({ time: round(from + i * HOP_SECONDS), db: toDb(peak) });
  }
  let peakSample = 0;
  let sumSquares = 0;
  for (const value of samples) {
    peakSample = Math.max(peakSample, Math.abs(value));
    sumSquares += value * value;
  }
  const strength = onsetStrength(energies);
  const onsets = pickOnsets(strength, from);
  const tempo = estimateTempo(strength);
  const loudest = Array.from(energies.keys())
    .sort((a, b) => energies[b]! - energies[a]!)
    .reduce<number[]>((picked, index) => (picked.length < 8 && picked.every((other) => Math.abs(other - index) * HOP_SECONDS > 0.5) ? [...picked, index] : picked), [])
    .map((index) => ({ time: round(from + index * HOP_SECONDS), db: toDb(energies[index]!) }));
  return {
    duration: round(duration),
    analysed_range: { from: round(from), to: round(to) },
    sample_rate: sampleRate,
    channels,
    peak_db: toDb(peakSample),
    rms_db: toDb(Math.sqrt(sumSquares / Math.max(1, samples.length))),
    envelope,
    onsets: onsets.slice(0, 300),
    onset_count: onsets.length,
    tempo: tempo ? { bpm: tempo.bpm, confidence: tempo.confidence } : null,
    beats: tempo && tempo.confidence > 0.1 ? beatGrid(tempo, strength.length, from) : [],
    loudest_moments: loudest,
    silences: silences(energies, from),
  };
}
