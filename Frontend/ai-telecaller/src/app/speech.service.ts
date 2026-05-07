import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

@Injectable({ providedIn: 'root' })
export class SpeechService {
  private recognition: any = null;
  private synth: SpeechSynthesis = window.speechSynthesis;

  isSupported(): boolean {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  listenOnce(lang = 'en-US'): Observable<string> {
    const subject = new Subject<string>();
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) {
      subject.error(new Error('SpeechRecognition not supported in this browser. Use Chrome or Edge.'));
      return subject.asObservable();
    }

    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.continuous = false;

    rec.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      subject.next(transcript);
      subject.complete();
    };
    rec.onerror = (event: any) => subject.error(new Error(event.error || 'speech error'));
    rec.onend = () => subject.complete();

    this.recognition = rec;
    rec.start();

    return subject.asObservable();
  }

  stopListening(): void {
    try { this.recognition?.stop(); } catch { /* ignore */ }
  }

  speak(text: string, lang = 'en-US'): Observable<void> {
    const subject = new Subject<void>();
    if (!('speechSynthesis' in window)) {
      subject.error(new Error('SpeechSynthesis not supported'));
      return subject.asObservable();
    }
    this.synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.onend = () => { subject.next(); subject.complete(); };
    utter.onerror = (e) => subject.error(e);
    this.synth.speak(utter);
    return subject.asObservable();
  }

  cancelSpeak(): void {
    this.synth.cancel();
  }
}
