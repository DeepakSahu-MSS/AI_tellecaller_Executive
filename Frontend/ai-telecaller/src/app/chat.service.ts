import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  model?: string;
}

export interface ChatResponse {
  reply: string;
  model: string;
}

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = 'http://localhost:5211/api/chat';

  send(messages: ChatMessage[], model?: string): Observable<ChatResponse> {
    const payload: ChatRequest = { messages, model };
    return this.http.post<ChatResponse>(this.apiUrl, payload);
  }

  transcribe(audio: Blob): Observable<{ transcript: string }> {
    const form = new FormData();
    const ext = audio.type.includes('mp4') ? 'mp4' : audio.type.includes('ogg') ? 'ogg' : 'webm';
    form.append('audio', audio, `utterance.${ext}`);
    return this.http.post<{ transcript: string }>(`${this.apiUrl}/transcribe`, form);
  }

  tts(text: string, voice?: string, rate?: string): Observable<Blob> {
    return this.http.post(`${this.apiUrl}/tts`, { text, voice, rate }, { responseType: 'blob' });
  }

  async *stream(messages: ChatMessage[], signal?: AbortSignal): AsyncGenerator<{ type: 'sentence' | 'done' | 'error'; text: string }> {
    const res = await fetch(`${this.apiUrl}/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'text/event-stream' },
      body: JSON.stringify({ messages }),
      signal
    });
    if (!res.ok || !res.body) {
      yield { type: 'error', text: `HTTP ${res.status}` };
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let sepIdx;
      while ((sepIdx = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, sepIdx);
        buf = buf.slice(sepIdx + 2);
        const lines = block.split('\n');
        let evt = 'message';
        let dataLine = '';
        for (const l of lines) {
          if (l.startsWith('event: ')) evt = l.slice(7).trim();
          else if (l.startsWith('data: ')) dataLine = l.slice(6);
        }
        if (!dataLine) continue;
        let parsed: any;
        try { parsed = JSON.parse(dataLine); } catch { continue; }
        const text = parsed?.data ?? '';
        if (evt === 'sentence') yield { type: 'sentence', text };
        else if (evt === 'done') yield { type: 'done', text };
        else if (evt === 'error') yield { type: 'error', text };
      }
    }
  }
}
