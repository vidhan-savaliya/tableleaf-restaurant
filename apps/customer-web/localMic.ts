import { base } from "../ui.tsx";
export function recordTurn(
  language: string,
  signal: AbortSignal,
  processing: () => void,
  level: (amount: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let stream: MediaStream | undefined, context: AudioContext | undefined;
    let stopped = false;
    const frames: Int16Array[] = [];
    let voiced = 0,
      quiet = 0,
      noise = 0.003;
    const timer = setTimeout(() => {
      cleanup();
      resolve("");
    }, 18000);
    function cleanup() {
      clearTimeout(timer);
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
      context?.close().catch(() => {});
    }
    signal.addEventListener(
      "abort",
      () => {
        cleanup();
        resolve("");
      },
      { once: true },
    );
    async function finish() {
      cleanup();
      if (voiced < 2) return resolve("");
      processing();
      try {
        const response = await fetch(base + "/transcribe?lang=" + language, {
          method: "POST",
          signal,
          headers: {
            "X-Restaurant": "1",
            "Content-Type": "application/octet-stream",
          },
          body: new Blob(frames.map((f) => f.buffer as ArrayBuffer)),
        });
        const body = await response.json();
        if (!response.ok) throw Error(body.error);
        resolve(body.text);
      } catch (e) {
        reject(e);
      }
    }
    async function start() {
      context = new AudioContext({ sampleRate: 16000 });
      await context.resume();
      await context.audioWorklet.addModule("/voice-pcm.js");
      if (stopped) return;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (stopped) {
        cleanup();
        return;
      }
      const capture = new AudioWorkletNode(context, "microphone-frames");
      capture.port.onmessage = ({ data }: { data: Int16Array }) => {
        if (stopped) return;
        frames.push(data);
        const rms =
          Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length) /
          32768;
        level(Math.min(1, rms * 18));
        if (!voiced) noise = Math.min(0.012, noise * 0.94 + rms * 0.06);
        if (rms > Math.max(0.007, noise * 2.2)) {
          voiced++;
          quiet = 0;
        } else quiet++;
        if (
          (voiced >= 2 && quiet >= 16) ||
          (!voiced && frames.length >= 145) ||
          frames.length >= 240
        )
          void finish();
      };
      context.createMediaStreamSource(stream).connect(capture);
      capture.connect(context.destination);
    }
    start().catch((e) => {
      cleanup();
      reject(e);
    });
  });
}
