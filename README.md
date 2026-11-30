# CellsInVitro

A cell biology learning and research platform: courses, study resources, research kits, consultancy, lab calculators and a lab management suite.

## Features

| Area | What it covers |
| --- | --- |
| Courses | Courses and packages, quizzes, progress tracking, verifiable certificates |
| Resource library | Study materials with per-user access |
| Research kits | Catalogue, checkout, order tracking and cancellations |
| Consultancy | Consultants, time slots and bookings |
| Tools | IC50, molarity, dilution and cell counting calculators, with free usage limits and subscriptions |
| Document services | Document modification requests |
| Lab Management Suite (LMS) | CryoSearch cell banking, stock management, electronic logbook, attendance and budgets |
| Chatbot | Biology assistant powered by Groq |
| Admin | Users, courses, kits, resources, orders, posters, maintenance mode, monitoring and audit log |

## Tech stack

- **Web:** Next.js 16, React 19, Tailwind CSS 4
- **API:** Hono on Node.js
- **Database:** PostgreSQL through Prisma 7 (Neon in production)
- **Services:** Razorpay (payments), Cloudinary (images), Brevo (email), Google sign-in, Formspree (contact form)
- **Tooling:** TypeScript, Turborepo, npm workspaces

## Project structure

```
apps/
  web/                  Next.js website (port 3001)
  server/               Hono API (port 3000)
    prisma/             Database schema and migrations
    src/routes/         API routes
    src/lib/            Business logic and integrations
    src/middleware/     Auth, admin, CSRF, body limits, maintenance
    tests/              End-to-end security tests
packages/
  ui/                   Shared React components
  eslint-config/        Shared ESLint config
  typescript-config/    Shared tsconfig files
scripts/                Start, backup and install helpers
```

The browser calls `/api/*` on the website, which forwards each request to the API. Large uploads go straight to the API.

## Getting started

### Prerequisites

- Node.js 22
- npm
- A PostgreSQL database (local or [Neon](https://neon.tech))

### 1. Install

```bash
git clone https://github.com/cellsinvitro/web.git
cd web
npm install
```

### 2. Configure environment variables

```bash
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.example apps/web/.env
```

At a minimum, set these in `apps/server/.env`:

- `DATABASE_URL`: your PostgreSQL connection string
- `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`: two different random values of at least 32 characters

For image uploads, payments, email, Google sign-in or the chatbot, also fill in the matching keys listed under [Environment variables](#environment-variables).

### 3. Set up the database

For a new development database, create the tables directly from the schema:

```bash
cd apps/server
npx prisma db push
cd ../..
```

> [!WARNING]
> The migrations in `apps/server/prisma/migrations` do not yet create every table in the schema (the lab management and OTP tables are among those missing). Running only `npm run db:migrate` on an empty database leaves it incomplete.

### 4. Run

```bash
npm run dev
```

| Service | URL |
| --- | --- |
| Website | http://localhost:3001 |
| API | http://localhost:3000 |
| API database health check | http://localhost:3000/health/db |

Without `BREVO_API_KEY`, verification codes are printed in the API console during development.

### 5. Create the first administrator

Register an account on the website, then promote it in the database:

```sql
UPDATE "User" SET role = 'ADMIN' WHERE email = 'you@example.com';
```

Sign in again. Administrators must set up two-factor sign-in before they can use the admin area at `/admin`.

If an administrator loses both the authenticator and the recovery codes, reset two-factor sign-in on a machine with database access:

```bash
npm run admin:reset-mfa --workspace=server -- you@example.com
```

## Environment variables

### API (`apps/server/.env`)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (required) |
| `DIRECT_URL` | Optional direct connection, preferred by Prisma commands and backups |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Sign-in tokens (required) |
| `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | Token lifetimes |
| `PORT` | API port, default `3000` (`npm run dev` always uses `3000`) |
| `FRONTEND_ORIGIN` | Website address allowed to call the API |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Google sign-in |
| `GOOGLE_ALLOWED_CLIENT_IDS` | Extra OAuth clients, for example the mobile app |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Payments |
| `ALLOW_DEV_PAYMENTS` | Development only: grant LMS access without payment when Razorpay is not configured |
| `BREVO_API_KEY`, `EMAIL_FROM` | Email: verification codes, certificates and reminders |
| `ADMIN_NOTIFICATION_EMAIL` | Extra recipient for administrator notifications |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Image uploads |
| `UPLOAD_DIR`, `COURSE_UPLOAD_DIR` | Where uploaded study materials and course files are stored (default: under `apps/server/uploads`) |
| `CERTIFICATE_SECRET` | Certificate verification |
| `MFA_ENCRYPTION_KEY` | Encrypts two-factor secrets; keep it stable |
| `PROXY_SHARED_SECRET` | Lets the API trust visitor addresses sent by the website |
| `TRUSTED_PROXY_HOPS` | Number of load balancers in front of the API |
| `TURNSTILE_SECRET_KEY` | Optional human check after repeated failed sign-ins |
| `CLAMAV_HOST`, `CLAMAV_PORT` | Optional virus scanning of uploads |
| `AUDIT_RETENTION_DAYS` | How long admin change records are kept |

### Website (`apps/web/.env`)

| Variable | Purpose |
| --- | --- |
| `API_ORIGIN` | API address the website forwards to |
| `NEXT_PUBLIC_API_URL` | API path used by the browser, default `/api` |
| `NEXT_PUBLIC_UPLOAD_API_URL` | API address for direct uploads |
| `NEXT_PUBLIC_FORMSPREE_ENDPOINT` | Contact form endpoint |
| `GROQ_API_KEY`, `GROQ_MODEL` | Chatbot key and optional model override |
| `PROXY_SHARED_SECRET` | Same value as on the API |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Optional Turnstile site key |

Never commit `.env` files.

## Scripts

Run these from the repository root.

| Command | Description |
| --- | --- |
| `npm run dev` | Start the website and API in watch mode |
| `npm run build` | Build all apps |
| `npm start` | Start the built API (used in production) |
| `npm run lint` | Lint all workspaces |
| `npm run check-types` | Type-check all workspaces |
| `npm run format` | Format TypeScript and Markdown with Prettier |
| `npm run db:migrate` | Apply database migrations |
| `npm run db:backup` | Write an encrypted database backup to `backups/` |
| `npm run db:restore -- backups/<file>.dump.enc` | Restore a backup into a separate database |

Backups need `BACKUP_PASSPHRASE` (16 or more characters) and the PostgreSQL command line tools (set `PG_BIN` if they are not on your `PATH`). Restores go into `RESTORE_DATABASE_URL`, which must differ from the live database.

## Testing

`apps/server/tests/security_test.py` runs end-to-end security checks against a local API and database. It needs Python 3 and `psql`. It writes to the database, so never point it at production. See the [test instructions](apps/server/tests/README.md).

GitHub Actions ([security.yml](.github/workflows/security.yml)) builds both apps, runs these tests, audits dependencies and scans for committed secrets on pull requests, pushes to `main` and a weekly schedule.

## Deployment

- **API:** [render.yaml](render.yaml) defines the Render service. The build applies migrations, and `npm start` runs the server. A [Dockerfile](Dockerfile) is also provided; set `AUTO_MIGRATE=true` to apply migrations when the container starts.
- **Website:** on Vercel, `API_ORIGIN` falls back to the production Render API if it is not set.

In production the API refuses to start if either JWT secret is shorter than 32 characters or if both are the same. Set `CERTIFICATE_SECRET`, `MFA_ENCRYPTION_KEY`, `RAZORPAY_WEBHOOK_SECRET` and `PROXY_SHARED_SECRET` as well. Uploaded files that are not stored in Cloudinary are written to local disk, so put the upload directories on persistent storage.
