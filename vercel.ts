// Render serves the API. Same-origin requests keep secure staff cookies on
// the Vercel domain and avoid cross-site cookie requirements on phones.
const backend = new URL(process.env.RENDER_API_ORIGIN || "");
if (
  backend.protocol !== "https:" ||
  !backend.hostname.endsWith(".onrender.com") ||
  backend.href !== backend.origin + "/"
) {
  throw new Error("Set RENDER_API_ORIGIN to your Render service HTTPS origin.");
}
export const config = {
  framework: "vite",
  buildCommand: "npm run build",
  outputDirectory: "dist",
  rewrites: [
    { source: "/api/:path*", destination: backend.origin + "/api/:path*" },
    { source: "/health", destination: backend.origin + "/health" },
    ...[
      "/register",
      "/staff",
      "/owner",
      "/owner/:slug",
      "/r/:slug",
      "/r/:slug/staff",
    ].map((source) => ({
      source,
      destination: "/index.html",
    })),
  ],
  headers: [
    {
      source: "/(.*)",
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        {
          key: "Content-Security-Policy",
          value:
            "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
        },
      ],
    },
  ],
};
