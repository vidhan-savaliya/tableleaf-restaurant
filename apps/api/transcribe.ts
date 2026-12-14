import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { Problem, check } from "./service.ts";
let worker: ChildProcessWithoutNullStreams | undefined;
let idle: NodeJS.Timeout | undefined;
let pending: ((text?: string) => void) | undefined;
function start() {
  const env: NodeJS.ProcessEnv = { HF_HUB_OFFLINE: "1", PYTHONUTF8: "1" };
  for (const key of [
    "PATH",
    "SYSTEMROOT",
    "WINDIR",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "HOME",
    "TEMP",
    "TMP",
    "HF_HOME",
    "VIRTUAL_ENV",
  ])
    env[key] = process.env[key];
  const child = spawn(
    "python",
    ["-u", fileURLToPath(new URL("./transcribe.py", import.meta.url))],
    { windowsHide: true, env },
  );
  const finish = () => {
    if (worker === child) {
      worker = undefined;
      pending?.();
    }
  };
  child.on("error", finish);
  child.on("exit", finish);
  child.stdin.on("error", finish);
  child.stderr.resume();
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (child !== worker) return;
    try {
      pending?.(JSON.parse(line).text);
    } catch {
      pending?.();
    }
  });
  return child;
}
function shutdown() {
  const child = worker;
  worker = undefined;
  child?.kill();
}
process.once("exit", shutdown);
export async function transcribe(
  audio: Buffer,
  language: string,
  dishes: string,
) {
  check(!pending, "Another voice request is running. Please try again.", 429);
  check(
    audio.length >= 3200 && audio.length <= 512000 && audio.length % 2 === 0,
    "Invalid microphone clip.",
  );
  clearTimeout(idle);
  worker ??= start();
  const child = worker;
  return new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      shutdown();
      pending?.();
    }, 22000);
    pending = (text) => {
      clearTimeout(timeout);
      pending = undefined;
      idle = setTimeout(shutdown, 180000);
      idle.unref();
      if (typeof text === "string") resolve(text);
      else
        reject(
          new Problem(
            "Local speech recognition is unavailable. Choose Browser or type below.",
            503,
          ),
        );
    };
    child.stdin.write(
      JSON.stringify({ pcm: audio.toString("base64"), language, dishes }) +
        "\n",
    );
  });
}
