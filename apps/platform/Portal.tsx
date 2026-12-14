import { useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ArrowLeft,
  ShieldCheck,
  Store,
  Check,
  Clock3,
  UserRound,
  Link2,
} from "lucide-react";
import { platformApi, errorText } from "../ui.tsx";

export function Header({ children }: { children?: ReactNode }) {
  return (
    <header className="leafHeader">
      <div className="shell row">
        <a className="brand" href="/">
          <img src="/flower.svg" alt="" />
          Tableleaf
        </a>
        <div className="leafLinks flex">
          {children ?? (
            <>
              <a href="/owner" className="flex">
                <ShieldCheck />
                Platform owner
              </a>
              <a href="/staff" className="leafButton">
                Restaurant sign in <ArrowUpRight />
              </a>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
const toSlug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 50)
    .replace(/^-|-$/g, "");
function MenuAddress({
  value,
  set,
  login = false,
}: {
  value: string;
  set: (slug: string) => void;
  login?: boolean;
}) {
  return (
    <label>
      {login ? "Restaurant menu address" : "Menu address"}
      <span className="menuAddress flex">
        <Link2 />
        <span>/r/</span>
        <input
          name="slug"
          placeholder="your-restaurant"
          required
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          onChange={(e) =>
            set(
              e.target.value
                .toLowerCase()
                .replace(/^.*\/r\//, "")
                .split(/[/?#]/)[0],
            )
          }
          pattern={
            login
              ? "(?:[a-z0-9]|-){2,50}"
              : "[a-z0-9](?:[a-z0-9]|-){1,48}[a-z0-9]"
          }
          title="Use 3–50 lowercase letters, numbers and hyphens. Start and end with a letter or number."
          maxLength={50}
        />
      </span>
    </label>
  );
}
function RestaurantLogin() {
  const [slug, set] = useState("");
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const forgot =
          (e.nativeEvent as SubmitEvent).submitter?.getAttribute("name") ===
          "forgot";
        location.assign("/r/" + slug + "/staff" + (forgot ? "?forgot=1" : ""));
      }}
    >
      <h1>Restaurant sign in</h1>
      <p>
        Enter the last part of your menu link to open the sign-in page for your
        restaurant.
      </p>
      <MenuAddress value={slug} set={set} login />
      <button className="primary">
        Continue <ArrowRight />
      </button>
      <button name="forgot">Forgot password?</button>
      <p>
        New to Tableleaf? <a href="/register">Register your restaurant</a>
      </p>
    </form>
  );
}
function Registration() {
  const [step, go] = useState(1),
    [name, setName] = useState(""),
    [custom, setCustom] = useState<string>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const slug = custom ?? toSlug(name);
  function stepTo(n: number) {
    fail("");
    go(n);
    window.scrollTo(0, 0);
  }
  if (step === 3)
    return (
      <section className="stack">
        <span className="leafSeal">
          <Clock3 />
        </span>
        <h1>Registration submitted</h1>
        <p>
          <strong>{name}</strong> is waiting for platform owner approval. Your
          menu stays private until then.
        </p>
        <div className="leafInfo">
          <small>Save your menu address</small>
          <strong>
            {location.origin}/r/{slug}
          </strong>
        </div>
        <p>
          Sign in to check the decision. Once approved, you can add dishes,
          create tables and invite your team.
        </p>
        <a href={"/r/" + slug + "/staff"} className="leafButton primary">
          Check status or sign in <ArrowRight />
        </a>
      </section>
    );
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (step === 1) return stepTo(2);
        if (busy) return;
        const { confirm, ...data } = Object.fromEntries(
          new FormData(e.currentTarget),
        );
        if (data.password !== confirm)
          return fail("The passwords don’t match. Enter them again.");
        wait(true);
        fail("");
        try {
          await platformApi("/register", {
            ...data,
            phone: String(data.phone).replace(/[ ()-]/g, ""),
          });
          stepTo(3);
        } catch (e: any) {
          if (e.status === 409) stepTo(1);
          fail(errorText(e));
        } finally {
          wait(false);
        }
      }}
    >
      <div className="leafIntro">
        <h1>Register your restaurant</h1>
        <p>
          {step === 1
            ? "Start with the details your guests will see."
            : "Create the account you’ll use to manage " + name + "."}
        </p>
      </div>
      <div className="leafSteps flex">
        <span aria-current={step === 1 ? "step" : undefined}>
          <i>{step === 1 ? <Store /> : <Check />}</i>Restaurant details
        </span>
        <div />
        <span
          className={step === 1 ? "later" : ""}
          aria-current={step === 2 ? "step" : undefined}
        >
          <i>
            <UserRound />
          </i>
          Owner account
        </span>
      </div>
      <div className="stack" hidden={step !== 1}>
        <label>
          Restaurant name
          <input
            name="name"
            autoComplete="organization"
            placeholder="e.g. The Spice Garden"
            maxLength={80}
            required={step === 1}
            pattern=".*\S.*"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <MenuAddress value={slug} set={setCustom} />
        <label>
          Restaurant phone
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            placeholder="+91 98765 43210"
            maxLength={23}
            required={step === 1}
            onChange={(e) =>
              e.target.setCustomValidity(
                /^\+?\d{7,15}$/.test(e.target.value.replace(/[ ()-]/g, ""))
                  ? ""
                  : "Enter 7 to 15 digits.",
              )
            }
          />
        </label>
        <label>
          Restaurant address
          <input
            name="address"
            autoComplete="street-address"
            placeholder="Street, area, city and postal code"
            minLength={3}
            maxLength={300}
            required={step === 1}
          />
        </label>
      </div>
      {step === 2 && (
        <div className="stack">
          <label>
            Owner name
            <input
              autoFocus
              name="owner"
              autoComplete="name"
              maxLength={80}
              required
            />
          </label>
          <label>
            Email
            <input
              name="email"
              type="email"
              autoComplete="username"
              maxLength={200}
              required
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 12 characters"
              minLength={12}
              maxLength={128}
              required
            />
          </label>
          <label>
            Confirm password
            <input
              name="confirm"
              type="password"
              autoComplete="new-password"
              required
            />
          </label>
        </div>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <div className="flex leafActions">
        {step === 2 && (
          <button type="button" disabled={busy} onClick={() => stepTo(1)}>
            <ArrowLeft /> Back
          </button>
        )}
        <button className="primary" disabled={busy}>
          {busy ? "Submitting…" : step === 1 ? "Continue" : "Submit for review"}{" "}
          <ArrowRight />
        </button>
      </div>
      <small className="flex reviewHint">
        <ShieldCheck />
        The platform owner reviews your registration before your restaurant goes
        live.
      </small>
    </form>
  );
}
export default function Portal({ login }: { login: boolean }) {
  return (
    <>
      <Header>
        {(login && (
          <a href="/register" className="leafButton">
            Register a restaurant <ArrowUpRight />
          </a>
        )) ||
          undefined}
      </Header>
      <main className="shell leafWelcome">
        <section className="leafPhoto">
          <div>
            <h2>From menu to table.</h2>
            <p>
              Bring QR menus, kitchen orders and reservations together in one
              dashboard.
            </p>
          </div>
        </section>
        <section className="leafForm">
          {login ? <RestaurantLogin /> : <Registration />}
        </section>
      </main>
    </>
  );
}
