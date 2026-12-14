import { useState } from "react";
import { KeyRound } from "lucide-react";
import { api, platformApi, errorText, slug } from "./ui.tsx";

export function Recovery({
  platform,
  token,
}: {
  platform: boolean;
  token: string | null;
}) {
  const [done, finish] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const action = platform ? platformApi : api;
  const reset = token !== null;
  return (
    <main className="center">
      <form
        className="panel stack login"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || done) return;
          const data = Object.fromEntries(new FormData(e.currentTarget));
          fail("");
          if (reset && data.password !== data.confirm)
            return fail("Passwords don’t match.");
          wait(true);
          try {
            if (reset)
              await action("/reset-password", {
                token,
                password: data.password,
              });
            else await action("/forgot-password", { email: data.email });
            finish(true);
          } catch (e) {
            fail(errorText(e));
          } finally {
            wait(false);
          }
        }}
      >
        <span className="leafSeal">
          <KeyRound />
        </span>
        <strong>
          {platform ? "Platform owner" : slug + " · Restaurant team"}
        </strong>
        <h2>
          {done
            ? reset
              ? "Password changed"
              : "Request submitted"
            : reset
              ? "Set a new password"
              : "Forgot password?"}
        </h2>
        {done ? (
          <p role="status">
            {reset
              ? "Your previous sessions have ended. Sign in with your new password."
              : "If an eligible account matches, a one-time link will arrive in its recovery inbox. Check your spam folder too. The link expires in 30 minutes."}
          </p>
        ) : (
          <>
            {reset ? (
              <>
                <label>
                  New password
                  <input
                    required
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                    placeholder="At least 12 characters"
                  />
                </label>
                <label>
                  Confirm password
                  <input
                    required
                    name="confirm"
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    maxLength={128}
                  />
                </label>
              </>
            ) : (
              <>
                <p>Enter your sign-in email to receive a private reset link.</p>
                <label>
                  Email
                  <input
                    type="email"
                    autoComplete="username"
                    required
                    maxLength={200}
                    name="email"
                  />
                </label>
              </>
            )}
            {error && (
              <div role="alert" className="error">
                {error}
              </div>
            )}
            <button className="primary" disabled={busy}>
              {busy
                ? "Please wait…"
                : reset
                  ? "Save new password"
                  : "Request reset link"}
            </button>
            {reset && error && <a href="?forgot=1">Request a new link</a>}
          </>
        )}
        <a href={location.pathname}>Back to sign in</a>
      </form>
    </main>
  );
}
