// Простые синтезированные звуки на WebAudio (без внешних файлов).
import type { Step } from '../shared/types';

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', gain = 0.06, delay = 0, slideTo?: number): void {
  const ac = audio();
  if (!ac) return;
  try {
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  } catch {
    /* ignore */
  }
}

function noise(dur: number, gain = 0.08, delay = 0): void {
  const ac = audio();
  if (!ac) return;
  try {
    const t0 = ac.currentTime + delay;
    const length = Math.max(1, Math.floor(ac.sampleRate * dur));
    const buffer = ac.createBuffer(1, length, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const g = ac.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    src.connect(filter).connect(g).connect(ac.destination);
    src.start(t0);
  } catch {
    /* ignore */
  }
}

export function playStepSound(step: Step): void {
  switch (step.kind) {
    case 'card':
      tone(520, 0.08, 'triangle', 0.05);
      tone(780, 0.1, 'triangle', 0.045, 0.07);
      break;
    case 'attack':
      if (step.dodged) tone(700, 0.16, 'sine', 0.05, 0, 1100);
      else {
        tone(170, 0.13, 'square', 0.055, 0, 70);
        noise(0.08, 0.05);
      }
      break;
    case 'stunned':
      tone(260, 0.22, 'sine', 0.05, 0, 130);
      break;
    case 'chain_destroyed':
      noise(0.4, 0.12);
      tone(95, 0.45, 'sawtooth', 0.06, 0, 38);
      break;
    case 'reaction':
      tone(440, 0.16, 'sine', 0.055);
      tone(554, 0.16, 'sine', 0.05, 0.09);
      tone(659, 0.28, 'sine', 0.05, 0.18);
      break;
    case 'trap_triggered':
      noise(0.3, 0.11);
      tone(110, 0.28, 'square', 0.07, 0, 55);
      break;
    case 'status_tick':
      tone(300, 0.14, 'sine', 0.045, 0, 190);
      break;
    case 'next_round':
      tone(420, 0.1, 'sine', 0.04);
      tone(560, 0.12, 'sine', 0.04, 0.09);
      break;
    case 'match_over':
      [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.26, 'triangle', 0.055, i * 0.12));
      break;
    default:
      break;
  }
}

export function playUi(kind: 'select' | 'deselect' | 'confirm' | 'error' | 'click'): void {
  switch (kind) {
    case 'select':
      tone(660, 0.06, 'triangle', 0.04);
      break;
    case 'deselect':
      tone(420, 0.06, 'triangle', 0.035);
      break;
    case 'confirm':
      tone(520, 0.08, 'triangle', 0.05);
      tone(780, 0.12, 'triangle', 0.05, 0.07);
      break;
    case 'error':
      tone(200, 0.14, 'square', 0.045);
      break;
    default:
      tone(480, 0.04, 'sine', 0.03);
      break;
  }
}
