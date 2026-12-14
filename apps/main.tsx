import { createRoot } from "react-dom/client";
import "@fontsource-variable/dm-sans";
import "@fontsource/dm-serif-display";
import "./style.css";
import Customer from "./customer-web/Customer.tsx";
import Staff from "./owner-dashboard/Staff.tsx";
import Portal from "./platform/Portal.tsx";
import Platform from "./platform/Platform.tsx";
import Landing from "./platform/Landing.tsx";
import { Recovery } from "./Recovery.tsx";
import { workspace, slug } from "./ui.tsx";
import "./platform/platform.css";
const path = location.pathname.replace(/\/$/, "");
window.addEventListener("hashchange", () => {
  if (
    (path === "/owner" || path.endsWith("/staff")) &&
    location.hash.startsWith("#reset=")
  )
    location.reload();
});
const token = new URLSearchParams(location.hash.slice(1)).get("reset");
const recovering =
  (path === "/owner" || (!!slug && path.endsWith("/staff"))) &&
  (token !== null || new URLSearchParams(location.search).has("forgot"));
if (recovering && token !== null) history.replaceState(null, "", path);
document.title = path.startsWith("/owner")
  ? "Platform owner · Tableleaf"
  : path.endsWith("/staff")
    ? "Restaurant sign in · Tableleaf"
    : "Register your restaurant · Tableleaf";
if (recovering) document.title = "Password recovery · Tableleaf";
if (!path) document.title = "Tableleaf · Restaurant ordering and reservations";
const preview = import.meta.env.VITE_PREVIEW_ONLY === "1";
if (path && preview) document.title = "Preview · Tableleaf";
createRoot(document.getElementById("root")!).render(
  !path ? (
    <>
      {preview && (
        <div role="status" className="previewBanner">
          Preview · Ordering, registration and sign-in are temporarily
          unavailable.
        </div>
      )}
      <Landing />
    </>
  ) : preview ? (
    <main className="center">
      <img src="/flower.svg" width="56" alt="" />
      <h1>Tableleaf preview</h1>
      <p>Online ordering and account access are still being set up.</p>
      <a href="/">Explore Tableleaf</a>
    </main>
  ) : recovering ? (
    <Recovery platform={path === "/owner"} token={token} />
  ) : path === "/owner" ? (
    <Platform />
  ) : !slug ? (
    <Portal login={path === "/staff"} />
  ) : workspace || path.endsWith("/staff") ? (
    <Staff />
  ) : (
    <Customer />
  ),
);
