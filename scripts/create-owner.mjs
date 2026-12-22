#!/usr/bin/env node
// Create (or reset) an owner staff account. Usage:
//   node scripts/create-owner.mjs <email> "<full name>" [password] [--branch CODE] [--all-branches]
// If password is omitted a temporary random password is generated and printed once.
import { randomBytes, scrypt as scryptCallback } from "node:crypto";
import { promisify } from "node:util";
import { Client } from "pg";

import { loadAppEnv } from "./load-env.mjs";

loadAppEnv();

const scrypt = promisify(scryptCallback);

// Keep in sync with src/lib/auth/password.ts.
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;
const MAX_MEM = 64 * 1024 * 1024;

async function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES);
  const derived = await scrypt(password, salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: MAX_MEM,
  });
  return [
    "scrypt",
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString("base64url"),
    derived.toString("base64url"),
  ].join("$");
}

function usage() {
  console.error('Usage: node scripts/create-owner.mjs <email> "<full name>" [password] [--branch CODE] [--all-branches]');
  process.exit(2);
}

const args = process.argv.slice(2);
let branchCode = "MAIN";
let allBranches = false;
const positional = [];
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--branch") {
    branchCode = args[i + 1] ?? "MAIN";
    i += 1;
  } else if (args[i] === "--all-branches") {
    allBranches = true;
  } else {
    positional.push(args[i]);
  }
}

const [emailArg, fullNameArg, passwordArg] = positional;
if (!emailArg || !fullNameArg) usage();

const email = emailArg.trim().toLowerCase();
const fullName = fullNameArg.trim();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Enter a valid email address.");
  process.exit(2);
}
if (!fullName) {
  console.error("Full name is required.");
  process.exit(2);
}

let password = passwordArg;
let generatedPassword = null;
if (!password) {
  generatedPassword = randomBytes(12).toString("base64url");
  password = generatedPassword;
}
if (password.length < 8) {
  console.error("Password must be at least 8 characters.");
  process.exit(2);
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("Missing DATABASE_URL. Set it in .env.local or the environment.");
  process.exit(1);
}

const client = new Client({ connectionString });
await client.connect();
try {
  await client.query("begin");
  await client.query("select set_config('app.actor_kind', 'system', true)");

  const branchResult = await client.query(
    "select id from public.branches where code = $1 and is_active",
    [branchCode],
  );
  const branch = branchResult.rows[0];
  if (!branch) {
    throw new Error(`Active branch ${branchCode} not found. Is the foundation migration applied?`);
  }

  const passwordHash = await hashPassword(password);
  const existing = await client.query(
    "select user_id from public.staff_profiles where lower(email) = $1",
    [email],
  );

  let userId;
  let action;
  if (existing.rows[0]) {
    userId = existing.rows[0].user_id;
    action = "updated";
    await client.query(
      `update public.staff_profiles
       set full_name = $2, password_hash = $3, default_branch_id = $4, is_active = true
       where user_id = $1`,
      [userId, fullName, passwordHash, branch.id],
    );
    // Password reset ends every existing session for this user.
    await client.query("delete from public.staff_sessions where user_id = $1", [userId]);
  } else {
    action = "created";
    const inserted = await client.query(
      `insert into public.staff_profiles (email, full_name, password_hash, default_branch_id, is_active)
       values ($1, $2, $3, $4, true)
       returning user_id`,
      [email, fullName, passwordHash, branch.id],
    );
    userId = inserted.rows[0].user_id;
  }

  await client.query(
    `insert into public.staff_roles (user_id, role)
     values ($1, 'owner')
     on conflict (user_id, role) do nothing`,
    [userId],
  );
  await client.query(
    `insert into public.staff_branches (user_id, branch_id)
     values ($1, $2)
     on conflict (user_id, branch_id) do nothing`,
    [userId, branch.id],
  );
  if (allBranches) {
    await client.query(
      `insert into public.staff_branches (user_id, branch_id)
       select $1, id from public.branches where is_active
       on conflict (user_id, branch_id) do nothing`,
      [userId],
    );
  }

  await client.query("commit");
  console.log(`Owner ${action}: ${email} (${fullName}) · branch ${branchCode}${allBranches ? " · all active branches" : ""}`);
  if (generatedPassword) {
    console.log(`Temporary password (shown once): ${generatedPassword}`);
  } else {
    console.log("Password set from the provided argument.");
  }
} catch (error) {
  await client.query("rollback").catch(() => undefined);
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await client.end();
}
