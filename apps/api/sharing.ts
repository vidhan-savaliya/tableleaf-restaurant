import express from "express";
import type { Server } from "node:http";
import { networkInterfaces } from "node:os";
import { BlockList } from "node:net";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import type { Row } from "../../packages/database/db.ts";
import { check, Problem } from "./service.ts";

export const isManager = (user: Row) => ["owner", "admin"].includes(user.role);

export function adapters() {
  return Object.entries(networkInterfaces())
    .flatMap(([name, entries]) =>
      (entries ?? [])
        .filter(
          (e) =>
            !e.internal &&
            e.family === "IPv4" &&
            e.cidr &&
            /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(e.address),
        )
        .map((e) => ({ name, address: e.address, cidr: e.cidr! })),
    )
    .sort(
      (a, b) => Number(/wi-?fi/i.test(b.name)) - Number(/wi-?fi/i.test(a.name)),
    );
}
// The Wi-Fi listener has no management routes. Each restaurant gets its own
// cookie path so different menus can stay open in different tabs.
function guestGate(origin: string, network: BlockList): express.RequestHandler {
  const secret = randomBytes(32);
  const proof = (slug: string) =>
    createHmac("sha256", secret).update(slug).digest("hex");
  const host = new URL(origin).host;
  return (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      req.get("host") !== host ||
      !network.check(req.socket.remoteAddress || "0.0.0.0")
    )
      return res.sendStatus(403);
    res.locals.guestOnly = true;
    const get = req.method === "GET";
    const page = req.path.match(/^\/r\/([a-z0-9-]{1,50})\/?$/);
    if (get && page) {
      res.cookie("menu_guest", proof(page[1]), {
        httpOnly: true,
        sameSite: "lax",
        path: "/api/" + page[1],
      });
      return next();
    }
    if (
      get &&
      /^\/(?:assets\/[\w.-]+|flower\.svg|special\.png|dishes\.png|manifest\.webmanifest)$/.test(
        req.path,
      )
    )
      return next();
    const api = req.path.match(/^\/api\/([a-z0-9-]{1,50})(\/.*)$/);
    if (
      !api ||
      !req.headers.cookie?.split(/;\s*/).includes("menu_guest=" + proof(api[1]))
    )
      return res.sendStatus(403);
    const route = api[2];
    if (
      get &&
      /^\/(?:menu|availability|orders|(?:orders|photos)\/[0-9a-f-]{36})$/.test(
        route,
      )
    )
      return next();
    if (
      req.method === "POST" &&
      route === "/orders" &&
      req.get("origin") === origin
    )
      return next();
    return res.sendStatus(403);
  };
}

export class GuestSharing {
  private server?: Server;
  private origin?: string;
  private app: express.Express;
  private networks: typeof adapters;
  constructor(app: express.Express, networks: typeof adapters) {
    this.app = app;
    this.networks = networks;
    if (process.env.PUBLIC_URL) {
      const url = new URL(process.env.PUBLIC_URL);
      check(
        url.protocol === "https:" &&
          !url.username &&
          !url.password &&
          url.pathname === "/" &&
          !url.search &&
          !url.hash,
        "Set PUBLIC_URL to the HTTPS origin of the deployed app.",
      );
      this.origin = url.origin;
    }
  }
  get mode() {
    return this.origin?.startsWith("https:")
      ? "public"
      : this.origin
        ? "wifi"
        : "local";
  }
  menuUrl(slug: string) {
    return (
      (this.origin ?? "http://127.0.0.1:" + (process.env.PORT || 3000)) +
      "/r/" +
      slug
    );
  }
  tableUrl(slug: string, token: string) {
    return this.menuUrl(slug) + "?table=" + token;
  }
  async start(
    address = process.env.GUEST_ADDRESS,
    port = Number(process.env.GUEST_PORT || 3001),
  ) {
    if (!address || this.origin) return;
    const adapter = this.networks().find((a) => a.address === address);
    check(
      adapter,
      "The configured guest Wi-Fi address is unavailable. Check GUEST_ADDRESS.",
    );
    const network = new BlockList();
    network.addSubnet(address, Number(adapter.cidr.split("/")[1]));
    const guest = express();
    guest.disable("x-powered-by");
    const server = guest.listen(port, address);
    await once(server, "listening");
    const bound = server.address();
    if (!bound || typeof bound === "string") {
      server.close();
      throw new Problem("Could not start the Wi-Fi menu.");
    }
    this.server = server;
    this.origin = "http://" + address + ":" + bound.port;
    guest.use(guestGate(this.origin, network));
    guest.use((req, res, next) => this.app(req, res, next));
  }
  async stop() {
    if (!this.server) return;
    const server = this.server;
    this.server = undefined;
    this.origin = undefined;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
