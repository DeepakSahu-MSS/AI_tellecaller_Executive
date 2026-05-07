# AI Telecaller Executive

A locally-hosted, hands-free AI telecalling assistant that talks to users in a natural Indian English female voice. Switch between text chat and a continuous voice mode — no buttons to press while talking.

Built with **Angular 21** (frontend), **.NET 8 Web API** (backend), and a fully local AI stack: **Ollama** for the LLM, **Whisper** for speech-to-text, and **Edge TTS** for natural neural speech synthesis.

## Features

- **Two modes** — text chat and continuous hands-free voice. Switch via header tabs.
- **Auto-greeting** — when voice mode opens, Neerja immediately introduces herself with a time-aware salutation (Good morning / afternoon / evening), optionally addressing the user by name: *"Good morning, &lt;name&gt;! Neerja this side from Master Software Solutions. How may I help you today?"*
- **Voice activity detection** — the browser detects when you start and stop talking; no push-to-talk button.
- **Streaming responses** — sentences are spoken as soon as the LLM produces them, so the first reply plays within ~1 second instead of waiting for the full answer.
- **Barge-in support** — start talking and the AI's audio cuts off mid-sentence so you can interrupt naturally.
- **Realistic Indian English voice** — uses Microsoft Edge's `en-IN-NeerjaNeural` neural TTS voice.
- **All offline LLM + STT** — Ollama and Whisper run entirely on your machine; only the TTS calls Microsoft's free Edge endpoint.

## Architecture

```
Browser (Angular)
   │ MediaRecorder + VAD
   ▼
.NET 8 API  ── /api/chat/stream     ──►  Ollama (llama3)
            ── /api/chat/transcribe ──►  Python + Whisper (tiny.en)
            ── /api/chat/tts        ──►  Python + edge-tts (en-IN-NeerjaNeural)
```

- **Frontend** — Angular 21 standalone components with signals. `MediaRecorder` + an `AnalyserNode` energy-based VAD captures utterances; SSE streaming consumes sentence-by-sentence LLM output and queues per-sentence TTS playback.
- **Backend** — ASP.NET Core 8 with CORS for `http://localhost:4200`. Endpoints proxy to local AI services. The TTS and STT endpoints spawn Python subprocesses and pipe audio over stdin/stdout.
- **AI services** — Ollama for chat, OpenAI Whisper for STT, Microsoft Edge TTS for voice synthesis. ffmpeg required by Whisper.

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/api/chat` | Single-shot chat completion |
| `POST` | `/api/chat/stream` | SSE streaming chat — emits one sentence per event |
| `POST` | `/api/chat/transcribe` | Multipart audio upload → Whisper → transcript |
| `POST` | `/api/chat/tts` | Text → MP3 audio in `audio/mpeg` |
| `GET`  | `/api/chat/health` | Confirms Ollama is reachable |

## Quick start

### Prerequisites
- .NET 8 SDK
- Node 20+ and Angular CLI 21
- Python 3.10+
- [Ollama](https://ollama.com) with a model pulled: `ollama pull llama3`
- ffmpeg on PATH (or configure `Whisper:FfmpegBin` in `appsettings.json`)
- `pip install openai-whisper edge-tts`

### Run
```bash
# Terminal 1 — Ollama
ollama serve

# Terminal 2 — Backend (http://localhost:5211)
cd Backend
dotnet run --launch-profile http

# Terminal 3 — Frontend (http://localhost:4200)
cd Frontend/ai-telecaller
npm install
ng serve
```

Open http://localhost:4200 in **Chrome** or **Edge**, optionally type your name in the header, then click **Voice**. Allow microphone access when prompted.

## Configuration

Edit `Backend/appsettings.json`:

```json
{
  "Ollama": { "BaseUrl": "http://localhost:11434", "Model": "llama3" },
  "Whisper": { "Python": "python", "Model": "tiny.en", "FfmpegBin": "..." },
  "Tts":     { "Voice": "en-IN-NeerjaNeural", "Rate": "+0%" }
}
```

- **Whisper model** — `tiny.en` (fastest) → `base.en` → `small.en` → `medium.en`. Bigger = more accurate, slower.
- **TTS voice** — any [Edge TTS voice](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=tts), e.g. `en-IN-NeerjaExpressiveNeural`, `en-IN-PrabhatNeural` (male), `en-US-AriaNeural`.
- **TTS rate** — `-50%` to `+200%`.

## Project structure

```
Backend/
  Controllers/ChatController.cs     # Chat / stream / transcribe / tts endpoints
  Scripts/transcribe_audio.py       # Whisper STT helper
  Scripts/tts_speak.py              # Edge TTS helper
  Program.cs                        # CORS, HttpClient, Swagger
  appsettings.json                  # Ollama / Whisper / TTS config

Frontend/ai-telecaller/
  src/app/
    app.{ts,html,css}               # Header with name input + mode toggle
    chat-panel.component.ts         # Text chat UI
    voice-panel.component.ts        # Hands-free voice UI with auto-greet
    chat.service.ts                 # API client + SSE streaming generator
    voice-recorder.service.ts       # MediaRecorder + energy-based VAD
    speech.service.ts               # Browser SpeechSynthesis fallback
```

## Tech stack

`Angular 21` · `TypeScript` · `RxJS` · `.NET 8` · `ASP.NET Core` · `Ollama` · `llama3` · `OpenAI Whisper` · `Edge TTS` · `Python` · `ffmpeg`

## License

MIT
