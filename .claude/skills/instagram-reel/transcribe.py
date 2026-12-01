import sys, subprocess, numpy as np
from faster_whisper import WhisperModel
m = WhisperModel("small", device="cpu", compute_type="int8")
for p in sys.argv[1:]:
    raw = subprocess.run(["ffmpeg","-nostdin","-i",p,"-f","s16le","-ac","1","-ar","16000","-"],capture_output=True,check=True).stdout
    audio = np.frombuffer(raw, np.int16).astype(np.float32)/32768.0
    segs, info = m.transcribe(audio, language="es", vad_filter=True)
    out = "\n".join(f"[{s.start:5.1f}] {s.text.strip()}" for s in segs)
    open(p.rsplit(".",1)[0]+".txt","w").write(out)
    print("==", p, f"{info.duration:.0f}s"); print(out)
