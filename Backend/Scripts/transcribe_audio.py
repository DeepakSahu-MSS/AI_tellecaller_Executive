"""Local Whisper transcription helper.

Reads a single audio file path from argv[1], prints the transcript to stdout.
Errors go to stderr, non-zero exit code.

Model is cached on first load. Default tiny.en for speed; override via
WHISPER_MODEL env var (e.g. "base.en", "small.en", "medium.en").
"""
import os
import sys

def main() -> int:
    if len(sys.argv) < 2:
        print("usage: transcribe_audio.py <audio_path>", file=sys.stderr)
        return 2

    audio_path = sys.argv[1]
    if not os.path.isfile(audio_path):
        print(f"file not found: {audio_path}", file=sys.stderr)
        return 2

    try:
        import whisper
    except ImportError:
        print("openai-whisper is not installed. Run: pip install openai-whisper", file=sys.stderr)
        return 3

    model_name = os.environ.get("WHISPER_MODEL", "tiny.en")
    model = whisper.load_model(model_name)
    result = model.transcribe(audio_path, fp16=False)
    text = (result.get("text") or "").strip()
    sys.stdout.write(text)
    return 0

if __name__ == "__main__":
    sys.exit(main())
