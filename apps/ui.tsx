import { useRef, useEffect, type ReactNode } from "react";
import { X, Minus, Plus } from "lucide-react";
export const workspace = /^\/owner\/[^/]/.test(location.pathname);
export const slug =
  location.pathname.match(/^\/(?:r|owner)\/([a-z0-9-]+)(?:\/|$)/)?.[1] || "";
export const base = (workspace ? "/api/_platform/workspace/" : "/api/") + slug;
export const root = "/r/" + slug;
export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  return request<T>(base + path, body);
}
export async function platformApi<T = any>(
  path: string,
  body?: unknown,
): Promise<T> {
  return request<T>("/api/_platform" + path, body);
}
async function request<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(
    url,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Restaurant": "1" },
          body: JSON.stringify(body),
        },
  );
  const result = await response.json().catch(() => {
    throw Object.assign(
      new Error(
        "The restaurant server is starting or unavailable. Please try again in a minute.",
      ),
      { status: response.ok ? 503 : response.status },
    );
  });
  if (!response.ok)
    throw Object.assign(new Error(result.error || "Please try again."), {
      status: response.status,
    });
  return result;
}
export function Brand({ name }: { name: string }) {
  return (
    <a
      className="brand"
      href={location.pathname.endsWith("/staff") ? root : location.href}
    >
      <img src="/flower.svg" alt="" />
      {name}
    </a>
  );
}
export function Photo({ photo }: { photo: string }) {
  if (photo.length === 36) {
    return (
      <div className="photo uploaded">
        <img src={"/api/" + slug + "/photos/" + photo} loading="lazy" alt="" />
      </div>
    );
  }
  const n = Number(photo);
  return (
    <div
      className={"photo " + (photo === "" ? "blank" : "")}
      style={
        photo !== ""
          ? {
              backgroundPosition:
                (n % 3) * 50 + "% " + (Math.floor(n / 3) * 100) / 3 + "%",
            }
          : {}
      }
    />
  );
}
export function Modal({
  children,
  title,
  close,
}: {
  children: ReactNode;
  title: string;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section className="modal">
        <header className="row">
          <h2>{title}</h2>
          <button aria-label="Close" className="icon" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  );
}
export function Quantity({
  value,
  change,
}: {
  value: number;
  change: (n: number) => void;
}) {
  return (
    <div className="quantity">
      <button aria-label="Remove one" onClick={() => change(value - 1)}>
        <Minus />
      </button>
      {value}
      <button
        disabled={value >= 30}
        aria-label="Add one"
        onClick={() => change(value + 1)}
      >
        <Plus />
      </button>
    </div>
  );
}
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Please try again.";
export const key = () =>
  crypto.randomUUID?.() ??
  "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
    (
      +c ^
      (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))
    ).toString(16),
  );
