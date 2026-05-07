import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ChatPanelComponent } from './chat-panel.component';
import { VoicePanelComponent } from './voice-panel.component';

type Mode = 'chat' | 'voice';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [ChatPanelComponent, VoicePanelComponent, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  protected readonly mode = signal<Mode>('chat');
  protected readonly userName = signal<string>('');

  setMode(m: Mode): void {
    this.mode.set(m);
  }

  onNameInput(value: string): void {
    this.userName.set(value);
  }
}
