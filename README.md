# Shoppinher

Storefront and shop management system (orders, POS, inventory, delivery, finance, staff portal) for Shoppinher, a floral crafts shop in Roxas City, Capiz.

- **Design & requirements:** [docs/DESIGN.md](docs/DESIGN.md) — the source of truth
- **Rules for AI coding agents:** [AGENTS.md](AGENTS.md)
- **AI session handoff:** [docs/AI_HANDOFF.md](docs/AI_HANDOFF.md) — current status, next task, and session log
- Original notes: [notes.txt](notes.txt)

## Stack

Next.js 16 (App Router, TypeScript) · Supabase (Postgres, Auth, Storage) · Tailwind CSS + shadcn/ui · Vercel

## First-time setup

1. Install Node.js 22.12+ (CI uses Node 24).
2. `npm install`
3. Copy `.env.example` to `.env.local` and fill in the Supabase URL, publishable key and secret key
   (Supabase Dashboard → Project Settings → API Keys).
4. Link and migrate the hosted database (no Docker/local database is used — all commands target the hosted project):
   ```bash
   npx supabase login          # opens a browser
   npm run db:link             # links project lflrxbadwqbxlnguygwm
   npm run db:push:dry         # preview pending migrations
   npm run db:push             # apply them (asks for confirmation)
   ```
5. In Supabase Dashboard → Authentication:
   - **Sign In / Providers → Email**: turn **off** "Allow new users to sign up" (staff are added by the owner).
   - **Users → Add user → Create new user**: create the owner account (email in `supabase/migrations/*_bootstrap_owner.sql`) with a password and "Auto confirm user". It becomes **Owner** of branch **MAIN** automatically.
6. `npm run dev` → open http://localhost:3000/login

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm run lint` / `npm run typecheck` / `npm test` | Quality checks (also run in GitHub Actions) |
| `npm run db:push:dry` / `npm run db:push` | Preview / apply new migrations on the hosted Supabase project |
| `npm run db:types` | Regenerate TypeScript types from the hosted database |

## Branches & deployments

- `main` → Vercel **Production** (auto-deploys `https://shoppinher.vercel.app`)
- Feature branches / PRs → Vercel **Preview** deployments
- `release` is retired and is not used for deployments.

See [docs/DESIGN.md §12.1.1](docs/DESIGN.md#1211-environments--hosting).
