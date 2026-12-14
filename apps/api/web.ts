import express from "express";
import { existsSync } from "node:fs";

export function serveWeb(app: express.Express) {
  app.use(
    "/assets",
    express.static("dist/assets", { immutable: true, maxAge: "1y" }),
  );
  for (const name of ["welcome", "special", "dishes"]) {
    if (!existsSync("dist/" + name + ".webp")) continue;
    app.get("/" + name + ".png", (req, res, next) => {
      res.vary("Accept");
      if (!req.get("accept")?.includes("image/webp")) return next();
      res.sendFile(name + ".webp", { root: "dist", maxAge: "1d" });
    });
  }
  app.use(express.static("dist"));
  app.get(
    [
      "/",
      "/register",
      "/staff",
      "/owner",
      "/owner/:slug",
      "/r/:slug",
      "/r/:slug/staff",
    ],
    (_, res) => res.sendFile("index.html", { root: "dist" }),
  );
}
