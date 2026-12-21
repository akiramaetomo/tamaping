import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { ensureLanCert } from "./tools/lanCert.mjs";

// What this server or build is running, shown on the debug overlay's
// `build=` line, so the wrong branch or a stale build is visible on screen.
// The dev server serves the working tree as it is on disk, so its git values
// are read again for every page it serves (a branch switched or a commit
// made while it runs shows at the next reload); a build reads them once.
// `dev_started=` stays the time the server started.
function git(command: string) {
  try {
    return execSync(`git ${command}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

function startedAt() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

// `--mode lan` (`npm run dev:lan`, `npm run preview:lan`) serves https with a
// local self-signed certificate: iPad WebKit runs plain-http pages about 15
// times slower. Without OpenSSL it falls back to http, with a warning.
function lanHttps(mode: string) {
  if (mode !== "lan") {
    return undefined;
  }
  const cert = ensureLanCert(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".cert"));
  if (!cert) {
    console.warn("[dotping] OpenSSL not found: serving plain http. iPad pages will run slowly (see docs/troubleshooting.md).");
    return undefined;
  }
  return { key: cert.key, cert: cert.cert };
}

// Puts the values on `window.__DOTPING_BUILD__` in every page's head, before
// the app's module runs (`src/app/buildInfo.ts` reads them).
function buildInfoPlugin(kind: "dev" | "build"): Plugin {
  const started = startedAt();
  return {
    name: "dotping-build-info",
    transformIndexHtml() {
      const info = {
        branch: git("rev-parse --abbrev-ref HEAD") || "unknown",
        commit: git("rev-parse --short HEAD") || "unknown",
        dirty: git("status --porcelain") !== "",
        startedAt: started,
        kind,
      };
      return [{
        tag: "script",
        children: `window.__DOTPING_BUILD__ = ${JSON.stringify(info).replace(/</g, "\\u003c")};`,
        injectTo: "head-prepend",
      }];
    },
  };
}

export default defineConfig(({ command, mode }) => ({
  plugins: [buildInfoPlugin(command === "serve" ? "dev" : "build")],
  base: "/",
  // `spin-lab.html`: `Spin Lab`, built with the app (`switches.html` is a
  // dev page and is not built). `crawler-help.html`: the Crawler help page.
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "index.html"),
        spinLab: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "spin-lab.html"),
        crawlerHelp: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "crawler-help.html"),
      },
    },
  },
  server: { https: lanHttps(mode) },
  preview: { https: lanHttps(mode) },
}));
