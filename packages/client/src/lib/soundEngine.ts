import type { ServerToClientEvents } from '@activity/shared';

type SfxCue = Parameters<ServerToClientEvents['sfx:cue']>[0]['cue'];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = false;

  get isEnabled(): boolean {
    return this.enabled;
  }

  unlock(): boolean {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.enabled = true;
      this.tone(587.33, 0.08, 'triangle', 0.09);
      return true;
    } catch {
      return false;
    }
  }

  toggle(): boolean {
    if (this.enabled) {
      this.enabled = false;
      return false;
    }
    return this.unlock();
  }

  playTick(urgent: boolean): void {
    if (!this.enabled || !this.ctx) return;
    this.tone(urgent ? 980 : 660, urgent ? 0.06 : 0.04, 'sine', urgent ? 0.12 : 0.06);
  }

  playCue(cue: SfxCue): void {
    if (!this.enabled || !this.ctx) return;

    switch (cue) {
      case 'round-start':
        this.sequence([
          [440, 0, 0.09, 'triangle'],
          [554.37, 0.08, 0.09, 'triangle'],
          [659.25, 0.16, 0.16, 'triangle'],
        ]);
        break;
      case 'success':
        this.sequence([
          [523.25, 0, 0.1, 'triangle'],
          [659.25, 0.09, 0.1, 'triangle'],
          [783.99, 0.18, 0.12, 'triangle'],
          [1046.5, 0.28, 0.26, 'triangle'],
        ]);
        break;
      case 'fail':
        this.sequence([
          [260, 0, 0.18, 'sawtooth'],
          [190, 0.18, 0.32, 'sawtooth'],
        ]);
        break;
      case 'steal':
        this.sequence([
          [392, 0, 0.12, 'square'],
          [466.16, 0.12, 0.12, 'square'],
          [523.25, 0.24, 0.2, 'square'],
        ]);
        break;
      case 'special':
        this.sequence([
          [587.33, 0, 0.08, 'sine'],
          [783.99, 0.08, 0.08, 'sine'],
          [987.77, 0.16, 0.08, 'sine'],
          [1174.66, 0.24, 0.22, 'sine'],
        ]);
        break;
      case 'undo':
        this.sequence([
          [620, 0, 0.08, 'sine'],
          [460, 0.08, 0.12, 'sine'],
        ]);
        break;
      case 'victory':
        this.sequence([
          [523.25, 0, 0.12, 'triangle'],
          [659.25, 0.12, 0.12, 'triangle'],
          [783.99, 0.24, 0.12, 'triangle'],
          [1046.5, 0.36, 0.38, 'triangle'],
          [783.99, 0.56, 0.12, 'triangle'],
          [1046.5, 0.68, 0.45, 'triangle'],
        ]);
        break;
    }
  }

  private sequence(notes: Array<[number, number, number, OscillatorType]>): void {
    if (!this.ctx) return;
    const base = this.ctx.currentTime;
    for (const [freq, delay, dur, type] of notes) {
      this.toneAt(freq, base + delay, dur, type, 0.12);
    }
  }

  private tone(freq: number, dur: number, type: OscillatorType, gainVal: number): void {
    if (!this.ctx) return;
    this.toneAt(freq, this.ctx.currentTime, dur, type, gainVal);
  }

  private toneAt(
    freq: number,
    startTime: number,
    dur: number,
    type: OscillatorType,
    gainVal: number,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(gainVal, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }
}

export const soundEngine = new SoundEngine();
