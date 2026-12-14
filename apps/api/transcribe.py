"""Local, in-memory transcription of bounded 16 kHz mono audio."""
import base64
import json
import sys
import numpy as np
from faster_whisper import WhisperModel

model = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=4,
                     local_files_only=True)
for line in sys.stdin.buffer:
    try:
        request = json.loads(line)
        samples = np.frombuffer(base64.b64decode(request["pcm"]), dtype="<i2")
        audio = samples.astype(np.float32) / 32768
        phrases, _ = model.transcribe(
            audio, language=request["language"], beam_size=3,
            condition_on_previous_text=False, vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 600, "min_speech_duration_ms": 140},
            hotwords=request["dishes"],
        )
        text = " ".join(p.text.strip() for p in phrases if p.no_speech_prob < 0.75)
        print(json.dumps({"text": text[:250]}), flush=True)
    except Exception:
        print(json.dumps({"error": True}), flush=True)
