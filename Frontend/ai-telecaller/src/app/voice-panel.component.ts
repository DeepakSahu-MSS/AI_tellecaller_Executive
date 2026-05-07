import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, input, signal } from '@angular/core';
import { ChatService, ChatMessage } from './chat.service';
import { SpeechService } from './speech.service';
import { VoiceRecorderFactory, ContinuousRecorder } from './voice-recorder.service';

type Status = 'idle' | 'greeting' | 'listening' | 'thinking' | 'speaking';

@Component({
  selector: 'app-voice-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="voice">
      <div class="status-ring" [class]="status()">
        <div class="pulse" [style.transform]="pulseScale()"></div>
        <div class="label">{{ statusLabel() }}</div>
      </div>

      <div class="transcript">
        @if (lastUser()) { <div class="line"><span class="tag">You:</span> {{ lastUser() }}</div> }
        @if (lastAi()) { <div class="line ai"><span class="tag">Neerja:</span> {{ lastAi() }}</div> }
        @if (!lastUser() && !lastAi() && active()) {
          <div class="hint">Hands-free mode is on. Just start talking.</div>
        }
      </div>

      @if (error()) { <div class="error">{{ error() }}</div> }

      <div class="controls">
        <button class="primary" (click)="toggleActive()">
          {{ active() ? 'End call' : 'Start call' }}
        </button>
        <button class="secondary" (click)="reset()" [disabled]="!active()">
          Reset conversation
        </button>
      </div>

      <div class="hint small">
        Tip: speak normally — Neerja detects when you stop and replies automatically.
      </div>
    </div>
  `,
  styles: [`
    .voice { display: flex; flex-direction: column; align-items: center; gap: 1.5rem; padding: 2rem; height: 100%; }
    .status-ring { width: 180px; height: 180px; border-radius: 50%; background: #f1f5f9; display: flex; flex-direction: column; align-items: center; justify-content: center; position: relative; transition: background 0.2s; }
    .status-ring.listening { background: #fee2e2; }
    .status-ring.thinking { background: #fef3c7; }
    .status-ring.speaking, .status-ring.greeting { background: #dcfce7; }
    .pulse { width: 80px; height: 80px; border-radius: 50%; background: #4f46e5; opacity: 0.85; transition: transform 0.1s linear; }
    .status-ring.listening .pulse { background: #ef4444; }
    .status-ring.thinking .pulse { background: #f59e0b; animation: pulse 1.2s infinite; }
    .status-ring.speaking .pulse, .status-ring.greeting .pulse { background: #10b981; animation: pulse 1.2s infinite; }
    @keyframes pulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.15); } }
    .label { position: absolute; bottom: 14px; font-size: 0.8rem; text-transform: uppercase; color: #475569; letter-spacing: 0.05em; }
    .transcript { width: 100%; max-width: 600px; min-height: 80px; background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 0.75rem 1rem; display: flex; flex-direction: column; gap: 0.5rem; }
    .line { font-size: 0.95rem; }
    .line.ai { color: #0f766e; }
    .tag { font-weight: 700; margin-right: 0.4rem; }
    .hint { color: #64748b; font-style: italic; }
    .hint.small { font-size: 0.85rem; }
    .controls { display: flex; gap: 0.75rem; }
    button { padding: 0.7rem 1.4rem; border-radius: 8px; font-weight: 600; cursor: pointer; border: none; font-size: 1rem; }
    .primary { background: #4f46e5; color: white; }
    .primary:disabled { background: #94a3b8; cursor: not-allowed; }
    .secondary { background: #e2e8f0; color: #0f172a; }
    .secondary:disabled { opacity: 0.5; cursor: not-allowed; }
    .error { color: #991b1b; background: #fee2e2; padding: 0.5rem 1rem; border-radius: 8px; max-width: 600px; }
  `]
})
export class VoicePanelComponent implements OnInit, OnDestroy {
  private readonly chat = inject(ChatService);
  private readonly speech = inject(SpeechService);
  private readonly recorderFactory = inject(VoiceRecorderFactory);

  readonly userName = input<string>('');

  protected readonly status = signal<Status>('idle');
  protected readonly active = signal(false);
  protected readonly lastUser = signal<string>('');
  protected readonly lastAi = signal<string>('');
  protected readonly error = signal<string | null>(null);
  protected readonly pulseScale = signal('scale(1)');

  private recorder: ContinuousRecorder | null = null;
  private currentAudio: HTMLAudioElement | null = null;
  private history: ChatMessage[] = this.freshHistory();

  protected statusLabel(): string {
    const s = this.status();
    return s === 'greeting' ? 'speaking' : s;
  }

  ngOnInit(): void {
    void this.startVoice();
  }

  ngOnDestroy(): void {
    this.stopVoice();
  }

  async toggleActive(): Promise<void> {
    if (this.active()) {
      this.stopVoice();
      return;
    }
    await this.startVoice();
  }

  async startVoice(): Promise<void> {
    this.error.set(null);
    try {
      const rec = this.recorderFactory.create({
        onSpeechStart: () => {
          this.cancelPlayback();
          this.status.set('listening');
        },
        onUtterance: (blob) => this.handleUtterance(blob),
        onLevel: (rms) => {
          const scale = 1 + Math.min(rms * 6, 0.6);
          this.pulseScale.set(`scale(${scale.toFixed(2)})`);
        },
        onError: (err) => this.error.set(err.message)
      }, { silenceThreshold: 0.025, silenceMs: 1100, minSpeechMs: 400 });

      await rec.start();
      rec.pause();
      this.recorder = rec;
      this.active.set(true);
      this.playGreeting(this.userName());
    } catch (err: any) {
      this.error.set(err?.message || 'Microphone access denied');
      this.active.set(false);
      this.status.set('idle');
    }
  }

  stopVoice(): void {
    this.recorder?.stop();
    this.recorder = null;
    this.cancelPlayback();
    this.active.set(false);
    this.status.set('idle');
  }

  private cancelPlayback(): void {
    this.audioQueue = [];
    this.audioQueueDone = true;
    this.playing = false;
    this.stopCurrentAudio();
  }

  reset(): void {
    this.history = this.freshHistory();
    this.lastUser.set('');
    this.lastAi.set('');
    this.error.set(null);
    this.playGreeting(this.userName());
  }

  private playGreeting(name: string): void {
    const greeting = this.buildGreeting(name);
    this.lastAi.set(greeting);
    this.history = [...this.history, { role: 'assistant', content: greeting }];
    this.status.set('greeting');
    this.speak(greeting);
  }

  private buildGreeting(name: string): string {
    const hour = new Date().getHours();
    let timeOfDay: string;
    if (hour < 12) timeOfDay = 'Good morning';
    else if (hour < 17) timeOfDay = 'Good afternoon';
    else timeOfDay = 'Good evening';

    const trimmed = (name || '').trim();
    const address = trimmed ? trimmed : 'dear';
    return `${timeOfDay}, ${address}! Neerja this side from Master Software Solutions. How may I help you today?`;
  }

  private handleUtterance(audio: Blob): void {
    this.recorder?.pause();
    this.status.set('thinking');

    this.chat.transcribe(audio).subscribe({
      next: (res) => {
        const transcript = (res.transcript || '').trim();
        if (!transcript) {
          this.recorder?.resume();
          this.status.set('listening');
          return;
        }
        this.lastUser.set(transcript);
        this.askAi(transcript);
      },
      error: (err) => {
        this.error.set(err?.error?.error || err?.message || 'Transcription failed');
        this.recorder?.resume();
        this.status.set('listening');
      }
    });
  }

  private async askAi(userText: string): Promise<void> {
    this.history = [...this.history, { role: 'user', content: userText }];
    this.lastAi.set('');
    this.status.set('speaking');
    this.audioQueue = [];
    this.audioQueueDone = false;

    let fullReply = '';
    try {
      for await (const evt of this.chat.stream(this.history)) {
        if (evt.type === 'sentence' && evt.text) {
          fullReply += (fullReply ? ' ' : '') + evt.text;
          this.lastAi.set(fullReply);
          this.enqueueTts(evt.text);
        } else if (evt.type === 'done') {
          this.history = [...this.history, { role: 'assistant', content: evt.text || fullReply }];
          this.audioQueueDone = true;
          this.processQueue();
        } else if (evt.type === 'error') {
          this.error.set(evt.text);
          this.audioQueueDone = true;
          this.processQueue();
        }
      }
    } catch (err: any) {
      this.error.set(err?.message || 'Stream failed');
      this.audioQueueDone = true;
      this.processQueue();
    }
  }

  private audioQueue: { text: string; blob?: Blob; ready: boolean }[] = [];
  private audioQueueDone = false;
  private playing = false;

  private enqueueTts(sentence: string): void {
    const item: { text: string; blob?: Blob; ready: boolean } = { text: sentence, ready: false };
    this.audioQueue.push(item);
    this.chat.tts(sentence).subscribe({
      next: (blob) => {
        item.blob = blob;
        item.ready = true;
        this.processQueue();
      },
      error: () => {
        item.ready = true;
        this.processQueue();
      }
    });
  }

  private processQueue(): void {
    if (this.playing) return;
    if (this.audioQueue.length === 0) {
      if (this.audioQueueDone) {
        this.recorder?.resume();
        if (this.active()) this.status.set('listening');
      }
      return;
    }
    const head = this.audioQueue[0];
    if (!head.ready) return;
    this.audioQueue.shift();
    if (!head.blob || head.blob.size === 0) {
      this.processQueue();
      return;
    }
    this.playing = true;
    const url = URL.createObjectURL(head.blob);
    const audio = new Audio(url);
    this.currentAudio = audio;
    const cleanup = () => {
      URL.revokeObjectURL(url);
      this.currentAudio = null;
      this.playing = false;
      this.processQueue();
    };
    audio.onended = cleanup;
    audio.onerror = cleanup;
    audio.play().catch(() => cleanup());
  }

  private speak(text: string): void {
    if (!text) {
      this.recorder?.resume();
      this.status.set('listening');
      return;
    }
    if (this.status() !== 'greeting') this.status.set('speaking');

    this.chat.tts(text).subscribe({
      next: (blob) => {
        if (!blob || blob.size === 0) {
          this.error.set('TTS returned empty audio');
          this.recorder?.resume();
          if (this.active()) this.status.set('listening');
          return;
        }
        this.playAudio(blob);
      },
      error: async (err) => {
        let detail = err?.message || 'TTS failed';
        if (err?.error instanceof Blob) {
          try { detail = await err.error.text(); } catch { /* ignore */ }
        }
        this.error.set(`TTS failed: ${detail}`);
        this.recorder?.resume();
        if (this.active()) this.status.set('listening');
      }
    });
  }

  private playAudio(blob: Blob): void {
    this.stopCurrentAudio();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    this.currentAudio = audio;
    const cleanup = () => {
      URL.revokeObjectURL(url);
      this.currentAudio = null;
      this.recorder?.resume();
      if (this.active()) this.status.set('listening');
    };
    audio.onended = cleanup;
    audio.onerror = cleanup;
    audio.play().catch((err) => {
      this.error.set('Audio autoplay blocked. Click anywhere on the page, then try again.');
      cleanup();
    });
  }

  private stopCurrentAudio(): void {
    if (this.currentAudio) {
      try { this.currentAudio.pause(); } catch { /* ignore */ }
      this.currentAudio = null;
    }
  }

  private freshHistory(): ChatMessage[] {
    return [
      { role: 'system', content: 'You are Neerja, a friendly AI tellecaller from Master Software Solutions speaking on a phone call. Keep replies short and conversational, under 2 sentences. Be warm and polite.' }
    ];
  }
}
