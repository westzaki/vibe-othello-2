let audioContext: AudioContext | null = null;
let soundBuffers: DiscSoundBuffers | null = null;

const PLACEMENT_SOUND_DURATION_SECONDS = 0.09;
const COLOR_CHANGE_SOUND_DURATION_SECONDS = 0.052;

interface DiscSoundBuffers {
  context: AudioContext;
  placement: AudioBuffer;
  colorChange: AudioBuffer;
}

interface AudioContextWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

export function primeGameAudio(): void {
  const context = getAudioContext();
  if (context !== null) {
    prepareSoundBuffers(context);
  }
  if (context?.state === "suspended") {
    void context.resume().catch(() => undefined);
  }
}

export function playMoveFeedbackSounds(colorChangeDelaysMs: number[]): void {
  const context = getAudioContext();
  if (context === null) {
    return;
  }

  if (context.state === "suspended") {
    void context.resume().catch(() => undefined);
  }

  try {
    const buffers = prepareSoundBuffers(context);
    const start = context.currentTime + 0.012;
    scheduleSample(context, buffers.placement, start);

    colorChangeDelaysMs.forEach((delayMs, index) => {
      const colorChangeStart = start + delayMs / 1_000;
      scheduleSample(
        context,
        buffers.colorChange,
        colorChangeStart,
        1 + (index % 3) * 0.045,
      );
    });
  } catch {
    // Audio feedback is an enhancement; gameplay must continue if an audio node fails.
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") {
    return null;
  }

  if (audioContext?.state === "closed") {
    audioContext = null;
  }

  if (audioContext !== null) {
    return audioContext;
  }

  const AudioContextConstructor =
    typeof window.AudioContext === "function"
      ? window.AudioContext
      : (window as AudioContextWindow).webkitAudioContext;
  if (AudioContextConstructor === undefined) {
    return null;
  }

  try {
    audioContext = new AudioContextConstructor();
    return audioContext;
  } catch {
    return null;
  }
}

function prepareSoundBuffers(context: AudioContext): DiscSoundBuffers {
  if (soundBuffers?.context === context) {
    return soundBuffers;
  }

  soundBuffers = {
    context,
    placement: createPlacementBuffer(context),
    colorChange: createColorChangeBuffer(context),
  };
  return soundBuffers;
}

function createPlacementBuffer(context: AudioContext): AudioBuffer {
  const buffer = createMonoBuffer(context, PLACEMENT_SOUND_DURATION_SECONDS);
  const samples = buffer.getChannelData(0);
  let noiseState = 0x4d595df4;

  for (let index = 0; index < samples.length; index += 1) {
    const time = index / context.sampleRate;
    const progress = time / PLACEMENT_SOUND_DURATION_SECONDS;
    const attack = Math.min(1, time / 0.004);
    const envelope = attack * (1 - progress) ** 2.4;
    const clickPhase = 2 * Math.PI * (690 * time - 2_440 * time * time);
    const thockPhase = 2 * Math.PI * (190 * time - 470 * time * time);
    noiseState = (noiseState * 1_664_525 + 1_013_904_223) >>> 0;
    const noise = (noiseState / 0xffff_ffff) * 2 - 1;
    samples[index] = envelope * (
      Math.sin(clickPhase) * 0.065 +
      Math.sin(thockPhase) * 0.045 +
      noise * 0.018
    );
  }

  return buffer;
}

function createColorChangeBuffer(context: AudioContext): AudioBuffer {
  const buffer = createMonoBuffer(context, COLOR_CHANGE_SOUND_DURATION_SECONDS);
  const samples = buffer.getChannelData(0);

  for (let index = 0; index < samples.length; index += 1) {
    const time = index / context.sampleRate;
    const progress = time / COLOR_CHANGE_SOUND_DURATION_SECONDS;
    const attack = Math.min(1, time / 0.003);
    const envelope = attack * (1 - progress) ** 2.2;
    const highPhase = 2 * Math.PI * (520 * time - 2_400 * time * time);
    const bodyPhase = 2 * Math.PI * (230 * time - 720 * time * time);
    samples[index] = envelope * (
      Math.sin(highPhase) * 0.045 + Math.sin(bodyPhase) * 0.025
    );
  }

  return buffer;
}

function createMonoBuffer(
  context: AudioContext,
  durationSeconds: number,
): AudioBuffer {
  return context.createBuffer(
    1,
    Math.ceil(context.sampleRate * durationSeconds),
    context.sampleRate,
  );
}

function scheduleSample(
  context: AudioContext,
  buffer: AudioBuffer,
  start: number,
  playbackRate = 1,
): void {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = playbackRate;
  source.connect(context.destination);
  source.start(start);
}
