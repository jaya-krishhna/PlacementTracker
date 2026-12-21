# Placement Tracker

**Keep every job and internship application up to date, straight from your inbox.**

Placement Tracker is a private web app for students. You route recruiter emails into one Gmail label; the app reads **only that label**, lets you approve which senders to trust, uses Google's Gemini model to understand each email (company, role, status, interview dates), and then creates or updates the matching application for you. A dashboard shows where every application stands and what is due next.

![Dashboard](docs/screenshots/dashboard.png)

---

## Contents

1. [Features](#features)
2. [Technologies used](#technologies-used)
3. [Architecture](#architecture)
4. [How it works](#how-it-works)
5. [Setup and installation](#setup-and-installation)
6. [Running the application](#running-the-application)
7. [Using the app](#using-the-app)
8. [Screenshots](#screenshots)
9. [Security and privacy](#security-and-privacy)
10. [API reference](#api-reference)
11. [Environment variables](#environment-variables)
12. [Project structure](#project-structure)
13. [Testing](#testing)
15. [AI development experience (Code0)](#ai-development-experience-code0)
16. [Known limitations and future work](#known-limitations-and-future-work)


---

## Features

**Applications**
- Add, edit, delete, search, filter and sort applications, with pagination.
- Seven clear statuses: Applied → Screening → Test → Interview → Accepted / Rejected / Withdrawn.
- Track the stage ("Round 2 - Technical"), next deadline or interview (date, or date and time), whether you need to act, package, job link, location, mode and notes.
- Applications created from email carry a **From email** badge and the latest email's one-line summary.

**Dashboard**
- Counts per status, total and "action required".
- A pipeline bar showing the share of each status.
- Upcoming deadlines in the next 14 days, soonest first ("in 2 days").

**Gmail automation**
- Connect Gmail with **read-only** access and pick **one label**; nothing outside that label is ever read.
- Senders found under the label are listed for you to **approve or exclude**, by address or whole domain (a domain covers its subdomains).
- Approved emails are read by the AI, which returns structured data: company, role, status, stage, next date, required action, rejection reason and a one-line summary.
- Each result **creates a new application or updates the matching one**, using company and role (not the sender).
- Unclear cases go to a **Needs review** panel where you link the email to an application, create a new one, or dismiss it.
- **Runs automatically every 10 minutes** (sync, then process, then apply), with manual buttons to run any step now.

**Reliability**
- An email never creates two applications, even if a run is interrupted and retried.
- An older email never overwrites newer information.
- If the AI is rate limited, the run stops and the rest wait for the next run; failed emails are retried up to 3 times.
- A fallback AI model takes over if the main one fails.

---

## Technologies used

| Layer | Technology |
| --- | --- |
| Frontend | React 19, React Router, Vite, plain CSS |
| Backend | Node.js 22, Express 5 (ES modules) |
| Database | MongoDB 8 with Mongoose |
| Validation and API docs | Zod (every request), OpenAPI generated from the same Zod schemas, Swagger UI |
| Authentication | JWT access tokens, rotating refresh tokens in HttpOnly cookies, Argon2id password hashing |
| Gmail | Google OAuth 2.0, Gmail API (`gmail.readonly`) via `googleapis` |
| AI | Google Gemini via `@google/genai`, with a primary and a fallback model |
| Background jobs | `node-cron` (every 10 minutes) |
| Security | Helmet, CORS allow-list, express-rate-limit, AES-256-GCM token encryption |
| Logging | Pino (structured JSON) |
| Testing | Vitest, Supertest, mongodb-memory-server |
| Deployment | Docker, Docker Compose, nginx (serves the built frontend) |

---

## Architecture

```mermaid
flowchart LR
    U([Browser]) -->|HTTP :3000| W["Web app<br/>React + Vite<br/>(served by nginx)"]
    W -->|"REST + JSON :8080<br/>Bearer token, refresh cookie"| A["API<br/>Node.js + Express"]
    A --> M[("MongoDB")]
    A -->|"read-only, one label"| G["Gmail API"]
    A -->|"email text → JSON"| AI["Gemini<br/>(primary + fallback)"]
    S["Scheduler<br/>every 10 min"] -. runs inside .- A
```

### Backend layers

Each layer has one job, and dependencies only point downward:

```
route → controller → service → repository / processor / client
```

| Layer | Responsibility |
| --- | --- |
| **Route** | Maps a URL to a controller; attaches auth, rate limits and validation |
| **Validation** | Zod schemas for body, params and query; unknown fields are rejected |
| **Controller** | Reads the validated request, calls one service, shapes the response |
| **Service** | Business logic; no Express objects |
| **Processor** | Pure functions with no I/O (matcher, normalisers, email cleaner, date handling), easy to unit test |
| **Repository** | The only code that talks to MongoDB; every query is scoped to the logged-in user |
| **Client / provider** | Wrappers for external systems: `gmail.client.js` is the only file that imports `googleapis`; the Gemini provider is the only file that imports the AI SDK |

The AI layer keeps **configuration separate from logic**: model names and keys live only in `ai.config.js` (read from environment variables), so changing models never touches application code. A `FakeProvider` lets the whole pipeline run without an API key.

### Data model

| Collection | Holds |
| --- | --- |
| `users` | Email, Argon2id password hash, token version |
| `refresh_tokens` | SHA-256 hashes of refresh tokens, grouped into login "families" (auto-deleted when expired) |
| `connected_accounts` | The Gmail account, encrypted refresh token, chosen label ID, status |
| `sender_rules` | Approved, excluded or pending senders (addresses and domains) |
| `email_events` | Per email: metadata only (From, Subject, date, thread), status, the validated AI result, matching details. **Never the body.** |
| `applications` | Your applications, manual or created from email |

---

## How it works

```mermaid
flowchart TD
    L["Gmail label"] -->|"1 · Sync<br/>metadata only"| P["pending_sender"]
    P -->|"approve sender"| Q["queued"]
    P -->|"exclude sender"| I["ignored"]
    Q -->|"2 · Process<br/>body → Gemini → JSON"| X["extracted"]
    Q -->|"not job related"| I
    X -->|"3 · Apply"| AP["applied<br/>(application created or updated)"]
    X -->|"unclear"| R["needs_review"]
    R -->|"link / create / dismiss"| AP
```

1. **Sync** lists the message IDs under your label (by label ID, never by search), stores each new email's From, Subject, date and thread, and detects senders. The first sync reads every page; later syncs stop at emails already stored, so nothing is fetched twice.
2. **Approve senders.** An address rule beats a domain rule; at the same level, *exclude* beats *approve*; `stripe.com` also covers `mail.stripe.com`. Personal-mail domains such as `gmail.com` only get address rules.
3. **Process** takes queued emails oldest first: it fetches the body, cleans it (prefers plain text, converts HTML, strips quoted replies and tracking links, shortens it), sends it to Gemini, **validates the JSON**, saves only the validated result, and discards the body.
4. **Apply** matches each extracted email to an application, in this order:
   1. No status or no company found → **needs review**.
   2. A reply in a thread that is already linked → that application.
   3. No application at that company → **create** one.
   4. Same company and same role → **update** it (more than one match → needs review). Role names are normalised, so "Software Engineer", "Software Engineer, Intern" and "Summer 2027 Intern - Software Engineer" are the same role.
   5. No role in the email → the single open application at that company (otherwise needs review).
   6. Internship vs full-time mismatch → needs review.
   7. Email older than the last applied one → only fills empty fields.
   8. Application already closed (accepted, rejected or withdrawn) → needs review, never reopened silently.

   Your own notes, package, job link and mode are never overwritten.

---

## Setup and installation

### Prerequisites

- **[Docker Desktop](https://www.docker.com/products/docker-desktop/)** (or Docker Engine with Compose). This is all you need to run the app.
- A **Google account** with access to [Google Cloud Console](https://console.cloud.google.com/), for the Gmail connection.
- A **Gemini API key** from [Google AI Studio](https://aistudio.google.com/), optional: without one, set `AI_PROVIDER=fake` to try the app with canned AI results.

### 1. Get the code

```bash
git clone https://github.com/jaya-krishhna/PlacementTracker.git
cd placement-tracker
```

### 2. Set up Gmail access (Google OAuth)

The app signs in to Gmail with your own Google OAuth client. This takes about five minutes and is free (no billing account needed).

**a. Create a project and enable the Gmail API**
1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a new project (e.g. *Placement Tracker*), then select it.
2. Go to **APIs & Services → Library**, search for **Gmail API**, and click **Enable**.

**b. Configure the consent screen**
1. Go to **APIs & Services → OAuth consent screen** (this opens **Google Auth Platform**). If it says *Google Auth platform not configured yet*, click **Get Started**.
2. **App information:** an app name (e.g. *Placement Tracker*) and your email as the support email.
3. **Audience:** choose **External**.
4. **Contact information:** your email. Accept the policy and click **Create**.
5. *(Optional)* **Data Access → Add or remove scopes:** add `https://www.googleapis.com/auth/gmail.readonly`. The app asks for this scope when connecting either way.

**c. Allow your Gmail account to sign in (test users)**

The app stays in **Testing** mode, so only accounts listed as test users can connect:
1. Open **Audience**.
2. Under **Test users**, click **Add users**.
3. Enter the Gmail address you will connect, plus any evaluator's address, and click **Save**.

Up to 100 test users can be added. Anyone not on this list sees *Error 403: access_denied* when connecting.

**d. Create the OAuth client**
1. Open **Clients → Create client**.
2. **Application type:** **Web application**; name it anything.
3. Under **Authorized redirect URIs**, click **Add URI** and enter exactly (no trailing slash):
   ```
   http://localhost:8080/api/gmail/callback
   ```
4. Click **Create**, then copy the **Client ID** and **Client secret**.

**e. Put the credentials in `.env`** (created in the next step):
```
GOOGLE_CLIENT_ID=<your client ID>.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=<your client secret>
```

When you connect, Google warns that the app is unverified (expected while it is in Testing): choose **Advanced → Go to Placement Tracker (unsafe) → Continue**, and allow read access to Gmail.

> **Evaluating someone else's setup?** Instead of creating your own client, ask the project owner to add your Gmail address under **Audience → Test users** and to share their client ID and secret.

### 3. Configure the environment

```bash
cp .env.example .env        # Windows: copy .env.example .env
```

Open `.env` and fill it in:

| Setting | What to put |
| --- | --- |
| `MONGO_ROOT_PASSWORD`, `MONGO_APP_PASSWORD` | Any passwords you choose |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `TOKEN_ENCRYPTION_KEY` | Generate with the command below |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From step 2 |
| `AI_PROVIDER`, `AI_PRIMARY_MODEL`, `AI_PRIMARY_API_KEY` | `gemini` plus a model ID and key from AI Studio, or `AI_PROVIDER=fake` |

Generate the three secrets (needs only Docker) and paste the printed lines into `.env`:

```bash
docker run --rm node:22-slim node -e "const c=require('crypto');console.log('JWT_ACCESS_SECRET='+c.randomBytes(48).toString('base64url'));console.log('JWT_REFRESH_SECRET='+c.randomBytes(48).toString('base64url'));console.log('TOKEN_ENCRYPTION_KEY='+c.randomBytes(32).toString('base64'))"
```

> You do not set a MongoDB connection string: Docker Compose builds it, and creates the app's own database user on the first start.

---

## Running the application

### With Docker (recommended)

```bash
docker compose up -d --build
```

The first build takes a few minutes. Then open:

| | URL |
| --- | --- |
| **Web app** | http://localhost:3000 |
| **API documentation (Swagger)** | http://localhost:8080/api/docs |
| Health check | http://localhost:8080/health |

| Command | What it does |
| --- | --- |
| `docker compose ps` | Shows the three containers (`mongo`, `server`, `client`) and their health |
| `docker compose logs -f server` | Follows the API log (startup problems are explained here) |
| `docker compose down` | Stops everything and **keeps** your data |
| `docker compose down -v` | Stops everything and **deletes** all data |

### Without Docker (development)

Needs Node.js 20.19+ or 22.12+ and a running MongoDB.

```bash
# API
cd server
cp .env.example .env              # fill in, including MONGODB_URI
npm install
npm run dev                       # http://localhost:8080

# Web app (second terminal)
cd client
npm install
npm run dev                       # http://localhost:3000
```

---

## Using the app

1. **Create an account** at http://localhost:3000.
2. Open the **Gmail** page and follow the five steps:
   1. **Connect Gmail.** While the app is in testing, Google shows an "unverified app" warning: choose *Advanced → Continue*.
   2. **Choose your label.** The page explains how to create a Gmail filter that sends recruiter emails there (and to tick *Also apply filter to matching conversations* so past emails are included).
   3. **Approve senders** detected under the label.
   4. **Sync → Process → Apply.** Or just wait: this runs automatically every 10 minutes.
   5. **Emails:** see each email's status and AI result; resolve anything marked **Needs review**.
3. Your **Applications** and **Dashboard** are now filled in and stay up to date as new emails arrive.

You can also add and edit applications by hand at any time.

---

## Screenshots



| | |
| --- | --- |
| **Dashboard:** counts, pipeline and upcoming deadlines<br/>![Dashboard](docs/screenshots/dashboard.png) | **Applications:** search, filter, sort; "From email" badge and latest summary<br/>![Applications](docs/screenshots/applications.png) |
| **Add / edit form**<br/>![Application form](docs/screenshots/application-form.png) | **Needs review:** link, create or dismiss<br/>![Review panel](docs/screenshots/review.png) |
| **Login**<br/>![Login](docs/screenshots/login.png) | |

**Gmail page:** connect, label, senders, pipeline and emails

![Gmail page](docs/screenshots/gmail.png)

<!-- Demo video: add a link here, e.g. [Watch the 3-minute demo](https://...) -->

---

## Security and privacy

- **Least access to Gmail:** only the `gmail.readonly` scope, and only messages under the one label you choose. The app never sends, deletes or changes email, and never creates labels or filters.
- **Email bodies are never stored or logged.** They are fetched at processing time, sent to the AI, and discarded; only the validated structured result is saved. A test checks this end to end.
- **Gmail tokens are encrypted at rest** with AES-256-GCM; tampering is detected. Revoked access marks the account *needs reconnect*.
- **Passwords** are hashed with Argon2id (OWASP parameters). Unknown email and wrong password return the same error, with equal timing.
- **Sessions:** a 15-minute access token kept in memory (never in localStorage) and a 7-day refresh token in an HttpOnly, SameSite cookie. Refresh tokens rotate on every use; reusing an old one revokes that whole login. "Log out everywhere" invalidates all access tokens at once.
- **OAuth connect is protected** by a signed, short-lived `state` plus a matching cookie in the same browser, so a connect link cannot be replayed by someone else.
- **Every input is validated** with Zod (unknown fields rejected), and MongoDB operator injection is blocked.
- **Prompt-injection defence:** email text is treated as untrusted data inside clearly delimited blocks; the model is told never to follow instructions in it, and its output must pass strict schema validation.
- **Rate limits** on login and registration, token refresh, and the sync, process and apply actions.
- **Per-user isolation:** every database query is scoped to the logged-in user.

---

## API reference

Full interactive documentation with request and response schemas: **http://localhost:8080/api/docs** (OpenAPI JSON at `/api/docs.json`). All endpoints except auth and the OAuth callback need `Authorization: Bearer <accessToken>`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | `/api/auth/register` | Create an account |
| POST | `/api/auth/login` | Log in (access token + refresh cookie) |
| POST | `/api/auth/refresh` | Rotate the refresh cookie, get a new access token |
| POST | `/api/auth/logout` | Log out this session |
| POST | `/api/auth/logout-all` | Log out everywhere |
| GET | `/api/auth/me` | Current user |
| GET, POST | `/api/applications` | List (search, status, sort, page) / create |
| GET, PATCH, DELETE | `/api/applications/{id}` | Read / update / delete one |
| GET | `/api/dashboard/summary` | Counts, action required, upcoming deadlines |
| GET | `/api/gmail/connect` | Google consent URL |
| GET | `/api/gmail/callback` | OAuth callback (called by Google) |
| GET | `/api/gmail/status` | Connection status and label |
| GET | `/api/gmail/labels` | Your Gmail labels |
| PUT | `/api/gmail/label` | Choose the label |
| DELETE | `/api/gmail/connection` | Disconnect (optionally delete email data) |
| GET, POST | `/api/gmail/senders` | List senders / add one manually |
| PATCH | `/api/gmail/senders/{id}` | Approve, exclude or reset a sender |
| POST | `/api/gmail/sync` | Sync email metadata from the label |
| GET | `/api/emails` | Stored emails (status filter, pagination) |
| POST | `/api/emails/process` | Run AI extraction on queued emails |
| POST | `/api/emails/{id}/reprocess` | Extract one email again |
| POST | `/api/emails/apply` | Create or update applications from extracted emails |
| PATCH | `/api/emails/{id}/resolve` | Resolve a needs-review email (link, create, dismiss) |
| GET | `/health` | Liveness and database status |

Errors always use one shape: `{ "error": { "code", "message", "details"?, "requestId"? } }`.

---

## Environment variables

**Docker setup** (root `.env`):

| Variable | Required | Description |
| --- | --- | --- |
| `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD` | Yes | MongoDB admin account |
| `MONGO_APP_PASSWORD` | Yes | Password for the app's own database user (applied on first start) |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Yes | Two different random values, 32+ characters |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Yes | Google OAuth client |
| `TOKEN_ENCRYPTION_KEY` | Yes | 32 random bytes, base64; do not change after connecting Gmail |
| `AI_PROVIDER` | No | `gemini` (default) or `fake` |
| `AI_PRIMARY_MODEL`, `AI_PRIMARY_API_KEY` | With `gemini` | Main model ID and API key |
| `AI_FALLBACK_MODEL`, `AI_FALLBACK_API_KEY` | No | Optional second model; key defaults to the primary key |
| `DEFAULT_TIMEZONE` | No | For dates without a time (default `Asia/Kolkata`) |
| `SCHEDULER_ENABLED` | No | `true` (default) or `false` |

**Additional settings when running the API without Docker** (`server/.env`, see `server/.env.example`): `NODE_ENV`, `PORT` (8080), `APP_BASE_URL` (http://localhost:3000), `MONGODB_URI`, optional `MONGODB_USERNAME` / `MONGODB_PASSWORD`, `GOOGLE_REDIRECT_URI`, `AI_MAX_BODY_CHARS`, `AI_TIMEOUT_MS`, `LOG_LEVEL`, `TRUST_PROXY`. The server validates all settings at start-up and refuses to start, naming the problem, if anything is missing or invalid.

---

## Project structure

```
placement-tracker/
├── docker-compose.yml        MongoDB + API + web app
├── .env.example              The one file to fill in for Docker
├── docker/mongo-init.js      Creates the app's database user on first start
├── docs/screenshots/
├── server/                   Express API
│   ├── Dockerfile
│   ├── src/
│   │   ├── app.js, server.js
│   │   ├── config/           Validated env, security settings, DB, Swagger
│   │   ├── common/           Errors, middleware (auth, validation, rate limits), logger, enums
│   │   ├── ai/               AI config, provider factory, Gemini / fake / fallback providers, extraction prompt and schema
│   │   └── modules/
│   │       ├── auth/         Register, login, tokens, refresh rotation
│   │       ├── users/
│   │       ├── applications/ CRUD + processors (normalisers, matcher, email-to-application mapping)
│   │       ├── dashboard/
│   │       ├── gmail/        OAuth connect, labels, encrypted tokens, Gmail client
│   │       ├── senders/      Sender rules and precedence
│   │       ├── emails/       Sync, AI processing, applying, review, body cleaner
│   │       └── scheduler/    Every-10-minutes pipeline
│   └── tests/                unit/ and integration/
└── client/                   React web app
    ├── Dockerfile, nginx.conf
    └── src/
        ├── main.jsx          Routes and session handling
        ├── api.js            All API calls (token refresh handled once)
        ├── ui.jsx            Shared layout, badges, dialogs, states
        ├── styles.css
        └── pages/            Auth, Dashboard, Applications, Gmail
```

---

## Testing

```bash
cd server
npm install
npm test
```

The suite has **300+ tests**:
- **Unit tests** (no database): password hashing, token rules, environment validation, the matcher (every rule and its order), role and company normalisation, date and time-zone handling, the email body cleaner, sender precedence, AI schema validation, prompt-injection delimiting, fallback and rate-limit behaviour, the scheduler, request validation and the OpenAPI document.
- **Integration tests** (real MongoDB; an in-memory database is downloaded on the first run, or set `MONGO_TEST_URI`): the full auth flow including refresh-token reuse detection, per-user data isolation, Gmail connect with encrypted storage, sync deduplication, processing (including "the body is never stored or logged"), applying, review, and retry safety after a simulated crash.

Gmail and Gemini are replaced with fakes in tests, so no real account or API key is needed.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `required variable … is missing a value` | That setting is empty in `.env` |
| The `server` container keeps restarting | `docker compose logs server` names the setting that is wrong (for example a secret that is too short) |
| `Authentication failed` in the server log | `MONGO_APP_PASSWORD` was changed after the first start. Run `docker compose down -v`, then `up` again (deletes data) |
| Port 3000, 8080 or 27017 already in use | Stop the other program using it (another MongoDB, or `npm run dev`) |
| Google shows `Error 403: access_denied` when connecting | That Gmail address is not a test user: add it under **Google Auth Platform → Audience → Test users** |
| Google shows `redirect_uri_mismatch` | The redirect URI in Google Cloud must be exactly `http://localhost:8080/api/gmail/callback` |
| Process says the AI rejected the key or model | Check `AI_PRIMARY_API_KEY` and `AI_PRIMARY_MODEL`, then `docker compose up -d` |
| Gmail page shows **Reconnect** after about a week | Expected while the Google app is in Testing mode (see below). Click Reconnect |

---

## AI development experience (Code0)

I used the **Code0 VS Code extension** as a code-aware assistant: it reads the repository itself (listing folders, opening files, searching, checking the git diff), so I could ask questions about the real code instead of pasting snippets. I treated its answers as a first draft and checked each claim against the source before relying on it. Other AI assistants were also used during development; the tasks below are the ones done with Code0.

![Code0 in VS Code](docs/screenshots/CODE0_working.png)

### Task 1: Understanding the authentication flow

**Asked Code0:** to walk through signup, login, JWT issuing and token revocation, naming the files and functions involved at each step, and to say which parts came from its index and which from my working tree.

**How it helped:** it explored the repository on its own (about 15 files) and produced a step-by-step map of each flow: route → controller → `auth.service.js` → `token.service.js` and the repositories, including refresh-token rotation, reuse detection and the `tokenVersion` check behind "log out everywhere". This was a fast way to confirm the layering was consistent end to end.

**What I verified:** I traced every step in the code. The map was accurate apart from one detail: it said the auth middleware attaches `{ userId, tokenVersion }` to the request, but `authenticateAccessToken` returns only `{ userId }` (`auth.service.js`), which is what `requireAuth` stores. Its answer on index vs. working tree was generic rather than file by file.

**Outcome:** a verified understanding of the auth flow, which I used for the security review below and for this README's Security section.

### Task 2: Security review of the auth module

**Asked Code0:** to review password hashing, JWT secret handling, token expiry, revocation logic, input validation and leaked secrets, rating each finding by severity.

**How it helped:** it confirmed the key controls with file references: Argon2id with OWASP parameters plus a dummy hash against timing attacks, JWT secrets validated for length and required to differ, 15-minute / 7-day token lifetimes, strict Zod validation, `.env` files ignored by git, and secret redaction in logs.

**What I verified:** it rated everything "Low" and mostly listed strengths, so I checked its claims myself. Its revocation finding mixed up two functions: a normal `logout` only revokes the refresh-token family, while `logout-all` also increments `tokenVersion`. So after a normal logout, an access token that was already issued stays valid until it expires (up to 15 minutes), a low-severity gap the review missed.

**Outcome:** no critical issues; one accepted low-severity limitation, now documented under [Known limitations](#known-limitations-and-future-work).

---

## Known limitations and future work

**Limitations**
- **Google "Testing" mode:** Google expires refresh tokens after 7 days for apps in testing, so Gmail must be reconnected weekly. Publishing the app requires Google's verification for Gmail scopes.
- **Polling instead of event-driven sync:** I wanted syncing to be event-driven, with Gmail push notifications delivered through Google Cloud Pub/Sub so that new emails are picked up the moment they arrive. Pub/Sub requires a Google Cloud **billing account**, and push also needs a public HTTPS endpoint, so I went with polling: the scheduler checks the label every 10 minutes (and the manual buttons run a step at once). New emails therefore appear within about 10 minutes rather than instantly.
- **Single server instance:** run locks and rate limits are kept in memory, which is right for one instance; several instances would need a shared store such as Redis.
- **One Gmail account and one label per user.**
- **Runs on `http://localhost`:** hosting it publicly would need HTTPS (secure cookies switch on automatically when `APP_BASE_URL` uses `https`).
- **Logout and access tokens:** a normal logout revokes the refresh token, but an access token already issued stays valid until it expires (at most 15 minutes); the web app discards it from memory immediately. "Log out everywhere" invalidates all access tokens at once.

**Future work**

- "Retry all failed" and CSV export of applications.
- Deadline reminders by email or notification.
- Event-driven sync with Gmail push notifications (Pub/Sub) once a billing account and a public HTTPS domain are available.