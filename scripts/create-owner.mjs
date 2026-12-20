#!/usr/bin/env node
import { randomBytes, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { loadEnvConfig } from "@next/env";
import { Pool } from "pg";

loadEnvConfig(process.cwd());

const scrypt = promisify(scryptCallback);

function arg(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function askHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    if (!stdin.isTTY) {
      reject(new Error("No TTY for password prompt. Set OWNER_PASSWORD instead."));
      return;
    }
    stdout.write(question);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    let value = "";
    const onData = (chunk) => {
      const text = chunk.toString("utf8");
      for (const char of text) {
        if (char === "\r" || char === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u0003") {
          cleanup();
          process.exit(130);
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        value += char;
      }
    };
    function cleanup() {
      stdin.off("data", onData);
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
    }
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

const email = (arg("--email") ?? "").trim().toLowerCase();
const fullName = (arg("--name") ?? "").trim();
if (!email) {
  console.error('Usage: npm run create-owner -- --email owner@example.com --name "Owner Name"');
  process.exit(1);
}

let password = process.env.OWNER_PASSWORD ?? "";
if (!password) {
  try {
    password = await askHidden("Owner password (min 8 characters): ");
    const confirm = await askHidden("Confirm password: ");
    if (password !== confirm) {
      console.error("Passwords do not match.");
      process.exit(1);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
if (password.length < 8) {
  console.error("Password must be at least 8 characters.");
  process.exit(1);
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("Missing DATABASE_URL. Set it in .env.local or the environment.");
  process.exit(1);
}

const pool = new Pool({ connectionString });
let exitCode = 0;

try {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const passwordHash = await hashPassword(password);
    const existing = await client.query(
      "select user_id from public.staff_profiles where lower(email) = lower($1)",
      [email],
    );

    let userId;
    if (existing.rows[0]) {
      userId = existing.rows[0].user_id;
      await client.query(
        `update public.staff_profiles
         set password_hash = $2,
             full_name = case when $3 <> '' then $3 else full_name end,
             is_active = true
         where user_id = $1`,
        [userId, passwordHash, fullName],
      );
    } else {
      const inserted = await client.query(
        `insert into public.staff_profiles (email, password_hash, full_name, is_active)
         values ($1, $2, $3, true)
         returning user_id`,
        [email, passwordHash, fullName],
      );
      userId = inserted.rows[0].user_id;
    }

    await client.query(
      `insert into public.staff_roles (user_id, role) values ($1, 'owner')
       on conflict (user_id, role) do nothing`,
      [userId],
    );

    const main = await client.query("select id from public.branches where code = 'MAIN'");
    if (main.rows[0]) {
      const branchId = main.rows[0].id;
      await client.query(
        "update public.staff_profiles set default_branch_id = $2 where user_id = $1",
        [userId, branchId],
      );
      await client.query(
        `insert into public.staff_branches (user_id, branch_id) values ($1, $2)
         on conflict (user_id, branch_id) do nothing`,
        [userId, branchId],
      );
    }

    await client.query("commit");
    console.log(`Owner ready: ${email}`);
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  exitCode = 1;
} finally {
  await pool.end();
}

process.exit(exitCode);
