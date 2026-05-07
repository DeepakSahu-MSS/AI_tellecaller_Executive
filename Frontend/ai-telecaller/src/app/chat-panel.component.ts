import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ChatService, ChatMessage } from './chat.service';

@Component({
  selector: 'app-chat-panel',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="chat">
      <div class="messages">
        @for (m of messages(); track $index) {
          <div class="msg" [class.user]="m.role === 'user'" [class.assistant]="m.role === 'assistant'">
            <div class="role">{{ m.role }}</div>
            <div class="content">{{ m.content }}</div>
          </div>
        }
        @if (loading()) {
          <div class="msg assistant"><div class="role">assistant</div><div class="content">…</div></div>
        }
        @if (error()) {
          <div class="msg error">{{ error() }}</div>
        }
      </div>

      <form class="composer" (submit)="$event.preventDefault(); send()">
        <input
          type="text"
          [(ngModel)]="input"
          name="msg"
          placeholder="Type your message…"
          [disabled]="loading()"
          autocomplete="off" />
        <button type="submit" [disabled]="loading() || !input.trim()">Send</button>
      </form>
    </div>
  `,
  styles: [`
    .chat { display: flex; flex-direction: column; height: 100%; }
    .messages { flex: 1; overflow-y: auto; padding: 1rem; display: flex; flex-direction: column; gap: 0.75rem; }
    .msg { padding: 0.6rem 0.9rem; border-radius: 10px; max-width: 75%; word-wrap: break-word; }
    .msg.user { align-self: flex-end; background: #4f46e5; color: white; }
    .msg.assistant { align-self: flex-start; background: #f1f5f9; color: #0f172a; }
    .msg.error { align-self: center; background: #fee2e2; color: #991b1b; max-width: 90%; }
    .role { font-size: 0.7rem; opacity: 0.7; margin-bottom: 2px; text-transform: uppercase; }
    .content { white-space: pre-wrap; }
    .composer { display: flex; gap: 0.5rem; padding: 0.75rem; border-top: 1px solid #e2e8f0; background: white; }
    .composer input { flex: 1; padding: 0.6rem 0.8rem; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 1rem; }
    .composer button { padding: 0.6rem 1.2rem; background: #4f46e5; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer; }
    .composer button:disabled { background: #94a3b8; cursor: not-allowed; }
  `]
})
export class ChatPanelComponent {
  private readonly chat = inject(ChatService);

  protected readonly messages = signal<ChatMessage[]>([
    { role: 'system', content: 'You are a friendly AI tellecaller executive. Keep replies concise.' }
  ]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected input = '';

  send(): void {
    const text = this.input.trim();
    if (!text || this.loading()) return;

    const next: ChatMessage[] = [...this.messages(), { role: 'user', content: text }];
    this.messages.set(next);
    this.input = '';
    this.loading.set(true);
    this.error.set(null);

    this.chat.send(next).subscribe({
      next: (res) => {
        this.messages.set([...this.messages(), { role: 'assistant', content: res.reply }]);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(err?.error?.error || err?.message || 'Request failed');
        this.loading.set(false);
      }
    });
  }
}
