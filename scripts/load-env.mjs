/**
 * Shared environment loader for standalone scripts.
 *
 * Loads the root-owned production env file (/etc/shoppinher/app.env, or
 * SHOPPINHER_APP_ENV) when it exists, then falls back to Next's normal .env*
 * loading in the current directory (local development). Existing environment
 * variables always win. Never logs env values.
 */
import { existsSync, readFileSync } from "node:fs";
import nextEnv from "@next/env";

function parseEnvText(text) {
  const result = {};
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice("export ".length).trim();
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

export function loadAppEnv(options = {}) {
  const appEnvFile = process.env.SHOPPINHER_APP_ENV || "/etc/shoppinher/app.env";
  if (existsSync(appEnvFile)) {
    let values = {};
    try {
      values = parseEnvText(readFileSync(appEnvFile, "utf8"));
    } catch {
      // If the file is unreadable, let the caller fail on missing required env.
    }
    for (const [key, value] of Object.entries(values)) {
      if (!(key in process.env) || process.env[key] === "") {
        process.env[key] = value;
      }
    }
  }
  const silent = options.silent ? { error() {}, warn() {}, info() {} } : undefined;
  const dev = options.dev ?? process.env.NODE_ENV !== "production";
  if (silent) {
    nextEnv.loadEnvConfig(process.cwd(), dev, silent);
  } else {
    nextEnv.loadEnvConfig(process.cwd(), dev);
  }
}
