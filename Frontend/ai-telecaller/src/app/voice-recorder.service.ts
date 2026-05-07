import { Injectable } from '@angular/core';

export interface VoiceRecorderEvents {
  onSpeechStart?: () => void;
  onUtterance?: (audio: Blob) => void;
  onError?: (err: Error) => void;
  onLevel?: (rms: number) => void;
}

interface Options {
  silenceThreshold?: number;
  silenceMs?: number;
  minSpeechMs?: number;
}

export class ContinuousRecorder {
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private speaking = false;
  private speechStartedAt = 0;
  private silenceStartedAt = 0;
  private rafId: number | null = null;
  private mimeType = '';
  private paused = false;

  constructor(
    private readonly events: VoiceRecorderEvents,
    private readonly opts: Options = {}
  ) {}

  async start(): Promise<void> {
    const threshold = this.opts.silenceThreshold ?? 0.02;
    const silenceMs = this.opts.silenceMs ?? 1200;
    const minSpeechMs = this.opts.minSpeechMs ?? 350;

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });

    const AudioCtor = (window as any).AudioContext || (window as any).webkitAudioContext;
    const ctx: AudioContext = new AudioCtor();
    this.audioCtx = ctx;
    this.source = ctx.createMediaStreamSource(this.stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.source.connect(this.analyser);

    this.mimeType = pickMimeType();
    this.recorder = new MediaRecorder(this.stream, this.mimeType ? { mimeType: this.mimeType } : undefined);
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.onstop = () => {
      const blob = new Blob(this.chunks, { type: this.mimeType || 'audio/webm' });
      this.chunks = [];
      const duration = Date.now() - this.speechStartedAt;
      if (duration >= minSpeechMs && blob.size > 0) {
        this.events.onUtterance?.(blob);
      }
    };
    this.recorder.onerror = (e: any) => this.events.onError?.(new Error(e?.error?.message || 'recorder error'));

    const buf = new Uint8Array(this.analyser.fftSize);
    const tick = () => {
      if (!this.analyser) return;
      this.analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / buf.length);
      this.events.onLevel?.(rms);

      if (!this.paused) {
        if (rms > threshold) {
          if (!this.speaking) {
            this.speaking = true;
            this.speechStartedAt = Date.now();
            this.chunks = [];
            try { this.recorder?.start(250); } catch { /* already started */ }
            this.events.onSpeechStart?.();
          }
          this.silenceStartedAt = 0;
        } else if (this.speaking) {
          if (this.silenceStartedAt === 0) {
            this.silenceStartedAt = Date.now();
          } else if (Date.now() - this.silenceStartedAt >= silenceMs) {
            this.speaking = false;
            this.silenceStartedAt = 0;
            try { this.recorder?.state === 'recording' && this.recorder.stop(); } catch { /* ignore */ }
          }
        }
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  pause(): void { this.paused = true; }
  resume(): void { this.paused = false; this.silenceStartedAt = 0; }

  stop(): void {
    this.paused = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    try { this.recorder?.state === 'recording' && this.recorder.stop(); } catch { /* ignore */ }
    this.source?.disconnect();
    this.analyser?.disconnect();
    try { this.audioCtx?.close(); } catch { /* ignore */ }
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.audioCtx = null;
    this.analyser = null;
    this.source = null;
    this.recorder = null;
    this.speaking = false;
  }
}

function pickMimeType(): string {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  for (const c of candidates) {
    if ((window as any).MediaRecorder?.isTypeSupported?.(c)) return c;
  }
  return '';
}

@Injectable({ providedIn: 'root' })
export class VoiceRecorderFactory {
  create(events: VoiceRecorderEvents, opts?: Options): ContinuousRecorder {
    return new ContinuousRecorder(events, opts);
  }
}
