const HOP_SECONDS = 0.01;
const WINDOW_SECONDS = 0.04;

function round(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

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

function frameEnergies(samples: Float32Array, sampleRate: number): Float32Array {
  const hop = Math.max(1, Math.round(sampleRate * HOP_SECONDS));
  const window = Math.max(hop, Math.round(sampleRate * WINDOW_SECONDS));
  const count = Math.max(0, Math.floor((samples.length - window) / hop) + 1);
  const energies = new Float32Array(count);
  for (let frame = 0; frame < count; frame++) {
    let sum = 0;
    const offset = frame * hop;
    for (let i = 0; i < window; i++) sum += samples[offset + i]! ** 2;
    energies[frame] = Math.sqrt(sum / window);
  }
  return energies;
}

function onsetStrength(energies: Float32Array): Float32Array {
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
      onsets.push(round(from + i * HOP_SECONDS));
      last = i;
    }
  }
  return onsets;
}

function estimateTempo(strength: Float32Array): { bpm: number; confidence: number; period: number } | null {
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
  return { bpm: round(60 / (bestLag * HOP_SECONDS), 1), confidence: round(Math.min(1, (best / average - 1) / 3), 2), period: bestLag };
}

function beatGrid(strength: Float32Array, period: number, from: number): number[] {
  let bestPhase = 0;
  let bestScore = -1;
  for (let phase = 0; phase < period; phase++) {
    let score = 0;
    for (let i = phase; i < strength.length; i += period) score += strength[i]!;
    if (score > bestScore) {
      bestScore = score;
      bestPhase = phase;
    }
  }
  const beats: number[] = [];
  for (let i = bestPhase; i < strength.length && beats.length < 400; i += period) beats.push(round(from + i * HOP_SECONDS));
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

export async function analyzeAudioFile(url: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read the staged audio (${response.status}).`);
  const context = new AudioContext();
  let buffer: AudioBuffer;
  try {
    buffer = await context.decodeAudioData(await response.arrayBuffer());
  } catch {
    throw new Error("The file has no audio track the panel can decode.");
  } finally {
    void context.close();
  }
  const from = Math.max(0, typeof input.from === "number" ? input.from : 0);
  const to = Math.min(buffer.duration, typeof input.to === "number" ? input.to : buffer.duration);
  if (to <= from) throw new Error(`The range ${from}s to ${to}s is empty; the audio is ${round(buffer.duration)}s long.`);
  const samples = monoSamples(buffer, Math.floor(from * buffer.sampleRate), Math.floor(to * buffer.sampleRate));
  const energies = frameEnergies(samples, buffer.sampleRate);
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
    duration: round(buffer.duration),
    analysed_range: { from: round(from), to: round(to) },
    sample_rate: buffer.sampleRate,
    channels: buffer.numberOfChannels,
    peak_db: toDb(peakSample),
    rms_db: toDb(Math.sqrt(sumSquares / Math.max(1, samples.length))),
    envelope,
    onsets: onsets.slice(0, 300),
    onset_count: onsets.length,
    tempo: tempo ? { bpm: tempo.bpm, confidence: tempo.confidence } : null,
    beats: tempo && tempo.confidence > 0.1 ? beatGrid(strength, tempo.period, from) : [],
    loudest_moments: loudest,
    silences: silences(energies, from),
  };
}
