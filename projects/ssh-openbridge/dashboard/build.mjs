import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(here, "dist");
const config = {
  supabaseUrl: process.env.SUPABASE_URL,
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY,
  relayUrl: process.env.RELAY_URL
};

for (const [key, value] of Object.entries(config)) {
  if (!value) throw new Error(`Missing build environment variable for ${key}`);
}
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
for (const file of ["index.html", "app.js", "styles.css"]) {
  fs.copyFileSync(path.join(here, file), path.join(output, file));
}
fs.writeFileSync(
  path.join(output, "config.js"),
  `window.OPENBRIDGE_CONFIG = ${JSON.stringify(config)};\n`,
  { mode: 0o644 }
);
console.log("Dashboard built.");
