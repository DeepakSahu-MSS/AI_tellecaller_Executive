"""Edge TTS synthesizer.

Reads text from stdin, writes MP3 audio to stdout.
Voice and rate are read from env vars TTS_VOICE and TTS_RATE.
"""
import asyncio
import os
import sys

async def synth(text: str, voice: str, rate: str) -> int:
    try:
        import edge_tts
    except ImportError:
        print("edge-tts is not installed. Run: pip install edge-tts", file=sys.stderr)
        return 3

    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
    sys.stdout.buffer.flush()
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            sys.stdout.buffer.write(chunk["data"])
    sys.stdout.buffer.flush()
    return 0

def main() -> int:
    text = sys.stdin.read().strip()
    if not text:
        print("empty input", file=sys.stderr)
        return 2

    voice = os.environ.get("TTS_VOICE", "en-IN-NeerjaNeural")
    rate = os.environ.get("TTS_RATE", "+0%")
    return asyncio.run(synth(text, voice, rate))

if __name__ == "__main__":
    sys.exit(main())
