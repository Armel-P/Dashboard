# Dashboard: Developer Documentation

This document is for people working on the code. For installing and running the app, see the [README](README.md).

## Contents

1. [Architecture overview](#1-architecture-overview)
2. [Tech stack and design decisions](#2-tech-stack-and-design-decisions)
3. [Repository layout](#3-repository-layout)
4. [Local development](#4-local-development)
5. [Backend](#5-backend)
6. [Authentication and sessions](#6-authentication-and-sessions)
7. [Services and widgets](#7-services-and-widgets)
8. [Database](#8-database)
9. [Frontend](#9-frontend)
10. [Docker, scripts and CI](#10-docker-scripts-and-ci)
11. [Known limitations and gotchas](#11-known-limitations-and-gotchas)

---

## 1. Architecture overview

Dashboard is a single deployable unit made of three runtime parts:

```
Browser ──► Actix Web (Rust) ──► PostgreSQL
              │   │
              │   └──► third-party APIs (Open-Meteo, SoundCloud)
              │
              └──► serves the built Angular app (static files + SPA fallback)
```

- The **backend** exposes a JSON API under `/api` and also serves the compiled Angular app from `web/dist/web-angular/browser`. Any path that is not a file and does not start with `/api/` returns `index.html`, so Angular's client-side routing works. Unknown `/api/*` paths return 404.
- The **frontend** is an Angular single-page app. It always talks to the backend through the relative base URL `/api`.
- The backend is the only component that talks to third-party APIs. The browser never sees third-party tokens.
- On startup the backend applies pending database migrations (embedded in the binary), then opens a connection pool.

Everything is wired up in `backend/src/main.rs`: environment loading, migrations, shared state (`web::Data`), the `/api` scope, and the static-file service.

## 2. Tech stack and design decisions

### Stack

| Layer | Technology | Role |
|-------|-----------|------|
| Backend language | Rust (edition 2024) | API server |
| Web framework | Actix Web 4 | HTTP server, routing, middleware, static files |
| Async runtime | Tokio | Concurrency |
| Database | PostgreSQL 18 | Persistent storage |
| ORM | Diesel 2 + `diesel-async` (deadpool pool) | Queries and migrations |
| API docs | Utoipa + Swagger UI | OpenAPI generation and interactive docs |
| Auth primitives | `argon2`, `jsonwebtoken`, `sha2` | Password hashing, access tokens, refresh-token hashing |
| Token encryption | `aes-gcm` | Encrypts third-party OAuth tokens at rest |
| HTTP client | `reqwest` | Calls to third-party APIs |
| Email | `lettre` (SMTP) | Verification emails |
| Frontend | Angular 22, standalone components, signals | Single-page app |
| Layout engine | GridStack (12 columns) | Drag/drop/resize grid |
| Styling | Tailwind CSS 4 + component CSS | UI |
| Frontend tests | Vitest via `ng test` | Unit tests |
| Containers | Docker, Docker Compose | Build and run |
| Dev mail | Mailpit | Local SMTP sink with web UI |

### Why PostgreSQL

PostgreSQL was chosen after considering SQLite, MySQL and MariaDB, with a focus on the project's requirements and compatibility with the Rust ecosystem.

**SQLite** is an excellent embedded database for lightweight applications that do not need a database server. For Dashboard, a dedicated relational database is a better foundation for persistent application data and future growth.

**MySQL and MariaDB** are mature, but a database choice is also a choice of ORM compatibility. Diesel provides a defined set of backends, and its MySQL backend has no separate, dedicated MariaDB backend, so MariaDB-specific compatibility is not a target of this project. Supporting another backend would also mean configuring and validating that integration.

**PostgreSQL** fits because:

- **Diesel integration:** the project uses Diesel's PostgreSQL backend directly, with `diesel-async` for asynchronous access.
- **Rich relational features:** constraints, transactions, indexing and advanced SQL.
- **Reliable persistence:** a mature foundation for storing application data consistently.
- **Room to grow:** it can accommodate more complex relationships and queries as the app evolves.
- **Simpler architecture:** one supported database means one configuration and one compatibility path.

PostgreSQL's `JSONB` type is also used directly: the dashboard layout (`users.dashboard_map`) and per-connection provider metadata (`oauth_connections.metadata`) are stored as JSONB.

### Other design decisions visible in the code

| Decision | Where | Notes |
|----------|-------|-------|
| One binary serves API and frontend | `main.rs`, `Dockerfile` | One container to deploy, no CORS, cookies stay same-origin |
| Short-lived JWT + long-lived refresh cookie | `password.rs`, `api/auth.rs` | See [section 6](#6-authentication-and-sessions) |
| JWT `sub` is the refresh-token row id, not the user id | `password.rs`, `middleware.rs` | Deleting the refresh token (logout, block) kills the session immediately, even though the JWT has not expired |
| Services behind a trait and a registry | `services/traits.rs`, `services/registery.rs` | New integrations are added without touching the API layer |
| Free vs authenticated widget endpoints | `api/widget.rs` | Services with no auth (Open-Meteo) are usable without an account, which powers `/demo` |
| Third-party tokens encrypted at rest | `crypto.rs`, `services/connection.rs` | AES-256-GCM, random nonce per value |
| OAuth 2 with PKCE (S256) and a `state` parameter | `services/oauth.rs`, `api/widget.rs` | |
| Migrations embedded in the binary | `db.rs` | The app migrates itself on startup |
| Admin approval for new accounts | `queries/users.rs`, `api/admin.rs` | New users get status `waiting` |

## 3. Repository layout

```
Dashboard/
├── backend/                     # Rust crate "dashboard"
│   ├── Cargo.toml
│   ├── diesel.toml              # schema output + migrations dir (../migrations)
│   └── src/
│       ├── main.rs              # startup, shared state, server, SPA fallback
│       ├── constants.rs         # lifetimes, TTLs, URLs, WEB_ROOT
│       ├── db.rs                # pool + embedded migrations
│       ├── schema.rs            # generated by Diesel CLI, do not edit by hand
│       ├── password.rs          # Argon2, JWT, token generation/hashing
│       ├── crypto.rs            # AES-256-GCM for third-party tokens
│       ├── mailer.rs            # SMTP verification email
│       ├── middleware.rs        # jwt_auth middleware
│       ├── utils.rs             # http_err, redirect, refresh-cookie builders
│       ├── api/                 # HTTP handlers, one file per area
│       │   ├── mod.rs           # /api scope + OpenAPI document
│       │   ├── auth.rs  user.rs  admin.rs  widget.rs
│       │   ├── about.rs  health.rs  docs.rs
│       │   └── helpers/         # get_refresh_token, admin_check
│       ├── queries/             # Diesel queries (users, refresh_tokens, oauth_connections)
│       ├── structs/             # DB models, request/response types, OAuth + provider types
│       ├── services/            # integrations
│       │   ├── traits.rs        # Service trait, ParamSpec, WidgetSpec, ServiceError
│       │   ├── registery.rs     # Registry of enabled services
│       │   ├── oauth.rs         # PKCE, authorize URL, code exchange, refresh
│       │   ├── connection.rs    # build_ctx, token decryption and auto-refresh
│       │   └── providers/       # open_meteo.rs, soundcloud.rs
│       └── bin/hash_password.rs # CLI to generate Argon2 hashes
├── web/                         # Angular app (project "web-angular")
│   └── src/app/
│       ├── app.routes.ts  auth.guards.ts  auth.service.ts  auth.interceptor.ts
│       ├── theme.service.ts
│       ├── auth/  home/  profile/  admin/  account-status/
│       ├── dashboard/           # shared grid component, dashboard page, demo page
│       ├── dialog/              # add / modify widget dialogs, config form
│       ├── widget/              # registry, types, one folder per widget
│       └── services/            # free-widget, oauth and Open-Meteo API clients
├── migrations/                  # Diesel migrations (shared by CLI and embedded build)
├── seed.sql                     # creates the admin account (psql variables)
├── Dockerfile                   # 3 stages: Angular build, Rust build, runtime
├── docker-compose.yml           # app, postgres, seed, mailpit
├── init  run  clean             # helper scripts
├── Docker.md                    # Docker command reference
└── .github/workflows/mirror.yml # CI: Docker build check
```

## 4. Local development

### Prerequisites

- Rust toolchain (the Dockerfile builds with Rust 1.98) and the OpenSSL development headers (the `openssl` crate is a dependency)
- Node.js 24 and npm
- Docker + Docker Compose (for PostgreSQL and Mailpit)
- [Diesel CLI](https://diesel.rs/guides/getting-started) with the `postgres` feature

### Option A: run everything in Docker

```bash
cp .env.example .env     # then edit it, see README
./init                   # postgres + migrations + admin seed
./run                    # build + start the full stack
```

This is what CI builds, and the quickest way to get a working stack. Rebuild with `./run` after code changes.

### Option B: backend and frontend on the host

Run only the supporting services in Docker:

```bash
docker compose up -d --wait postgres mailpit
```

Prepare the backend:

1. `.env` points `DATABASE_URL` at the Docker hostname `postgres`. On the host, override it:
   ```bash
   export DATABASE_URL="postgres://dashboard:<POSTGRES_PASSWORD>@localhost:5432/dashboard"
   ```
2. `SMTP_HOST` is **not** in `.env.example` (Compose injects `mailpit` for the `app` container). On the host, set it yourself:
   ```bash
   export SMTP_HOST=localhost
   ```
3. Migrations are embedded with `embed_migrations!("migrations")`, which resolves **relative to the `backend/` crate**, while the real folder is `migrations/` at the repository root. The Dockerfile copies it into `backend/` before building. For a host build, make the same folder visible:
   ```bash
   ln -s ../migrations backend/migrations
   ```
4. Seed the admin once: `docker compose run --rm seed`.

Build the frontend in watch mode:

```bash
cd web
npm ci
npm run watch            # ng build --watch --configuration development
```

Run the backend **from the repository root**, because `WEB_ROOT` (`./web/dist/web-angular/browser`) is relative to the working directory:

```bash
cargo run --manifest-path backend/Cargo.toml
```

Then open http://localhost:8080.

> **Why not `ng serve`?** The frontend calls the relative path `/api`, and `angular.json` has no dev-server proxy, so `ng serve` on port 4200 cannot reach the backend. The app is also built around `http://localhost:8080` (see [section 11](#11-known-limitations-and-gotchas)). Adding a `proxy.conf.json` would be a reasonable improvement.

### Backend command-line flags

| Flag | Effect |
|------|--------|
| `-b`, `--bind <addr> <port>` | Override the bind address and port taken from the environment |
| `--ssl` | Serve HTTPS using `key.pem` and `cert.pem` from the working directory |

### Tests

- Frontend: `cd web && npm test` (Vitest). Specs exist for the app shell, auth service, auth page, admin page, home, profile and dashboard.
- Backend: there are currently no Rust tests.

### Formatting

`web/.prettierrc` and `web/.editorconfig` define the frontend style.

## 5. Backend

### Request lifecycle

```
request ─► Actix ─► /api scope ─► (jwt_auth middleware, if the scope is protected)
                                   └─► handler ─► queries/ or services/ ─► JSON response
```

`api::configure` mounts these scopes under `/api`: `about.json`, `admin`, `auth`, `docs`, `health`, `user`, `widgets`.

Shared state registered in `main.rs` and injected with `web::Data<T>`:

| Type | Purpose |
|------|---------|
| `DbPool` | `diesel-async` + deadpool pool, max 5 connections |
| `Vec<u8>` | The `SECRET` bytes used to sign and verify JWTs |
| `Registry` | The enabled services |
| `reqwest::Client` | Shared HTTP client |
| `PendingSignups` | In-memory map of unverified registrations (5 min TTL) |
| `PendingAuths` | In-memory map of OAuth `state` values (10 min TTL) |
| `Mailer` | SMTP sender |

### Conventions

- **Errors** are returned as `utils::http_err(status, "message")`, which produces `{"message": "..."}` JSON. The frontend relies on some of these messages (see [section 6](#6-authentication-and-sessions)), so changing them is a breaking change.
- **Queries** live in `queries/`, one file per table, and take an `&mut AsyncPgConnection`.
- **Handlers** declare their OpenAPI docs with `#[utoipa::path(...)]`, and must also be listed in the `#[openapi(paths(...))]` block in `api/mod.rs` to appear in Swagger.
- **Admin checks** call `helpers::admin_check`, which resolves the refresh token from the JWT and then checks `users.admin_level`.

### Endpoint reference

Authentication column: **public**, **JWT** (valid `Authorization: Bearer` access token), **admin** (JWT plus `admin_level`).

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/api/health` | public | Liveness check |
| GET | `/api/about.json` | public | Client host, server time, services and widgets |
| POST | `/api/auth/register` | public | Start registration, sends verification email |
| GET | `/api/auth/verify?token=` | public | Confirm email, create account, set refresh cookie, redirect to `/dashboard` |
| POST | `/api/auth/login` | public | Email + password, returns access token and sets refresh cookie |
| POST | `/api/auth/get_jwt` | refresh cookie | Exchange the refresh cookie for a new access token |
| POST | `/api/auth/disconnect` | JWT | Log out, delete the refresh token, clear the cookie |
| POST | `/api/user/delete` | JWT | Delete the account (related rows cascade) |
| PUT | `/api/user/update-map` | JWT | Save the dashboard layout |
| GET | `/api/user/get-map` | JWT | Load the dashboard layout (404 if none saved) |
| GET | `/api/admin/is_admin/{id}` | admin | Whether a user is admin |
| GET | `/api/admin/status/{id}` | admin | A user's status |
| PATCH | `/api/admin/modify_status/{id}/{status}` | admin | Set status to `active` or `blocked` (blocking also revokes sessions) |
| GET | `/api/admin/users/count` | admin | Count users, optionally by status |
| POST | `/api/admin/users/list` | admin | Paginated user list (max page size 100) |
| POST | `/api/admin/users/search` | admin | Search users |
| GET | `/api/widgets/catalog-free/{service}` | public | Catalog of a service that needs no auth |
| POST | `/api/widgets/free/{service}/{widget_id}` | public | Widget data for a no-auth service |
| GET | `/api/widgets/connect/{service}/callback` | public | OAuth redirect target |
| POST | `/api/widgets/connect/{service}` | JWT | Start OAuth, returns the provider authorize URL |
| DELETE | `/api/widgets/connect/{service}` | JWT | Disconnect a service |
| GET | `/api/widgets/connected/{service}` | JWT | Whether the user is connected |
| GET | `/api/widgets/catalog/{service}` | JWT | Catalog (with dynamic options such as playlists) |
| POST | `/api/widgets/{service}/{widget_id}` | JWT | Widget data. Params are sent as a JSON body |
| GET | `/api/docs/openapi.json` | public | OpenAPI document |
| GET | `/api/docs/swagger-ui/` | public | Swagger UI |

Widget data is fetched with `POST` and a JSON body only because the `QUERY` HTTP method is not yet supported by the tooling. A `TODO` in `api/widget.rs` and `widget.service.ts` tracks the migration.

## 6. Authentication and sessions

### Sign-up

1. `POST /api/auth/register` rejects an already-registered email (409), hashes the password with Argon2, stores the pending signup in memory under a random token, and emails a link to `GET /api/auth/verify?token=...`.
2. `GET /api/auth/verify` checks the token (valid for 5 minutes), inserts the user with status **`waiting`**, creates a refresh token, sets the cookie and redirects to `/dashboard`.
3. A `waiting` user cannot obtain an access token. The login and refresh endpoints answer `401 "User not accepted yet"`, and the frontend routes the user to `/waiting`.
4. An admin sets the status to `active` in `/admin`. A `blocked` user gets `401 "User is blocked"` and is routed to `/blocked`.

User statuses: `waiting`, `active`, `blocked`. The seed script creates the admin directly as `active` with `admin_level = TRUE`.

### Tokens

| Token | Lifetime | Storage | Notes |
|-------|----------|---------|-------|
| Access token (JWT) | 1 day | Browser memory only (Angular signal) | `sub` = refresh-token row id, `aud` = API URL, `iss` = front URL |
| Refresh token | 30 days | Cookie `refresh_token` = `<row id>.<secret>`. Only `SHA-256(secret)` is stored in the DB | `HttpOnly`, `Secure`, `SameSite=Strict`, path `/` |

### Flow

1. `login` verifies the password and returns `{ access_token, user }` plus the refresh cookie.
2. Protected routes use the `jwt_auth` middleware, which validates the JWT and puts the refresh-token id into the request extensions. Handlers then load the refresh-token row to find the user. If the row is gone, the request fails, so logout and blocking take effect immediately.
3. On every page load, the frontend runs `AuthService.initialize()`, which calls `POST /api/auth/get_jwt` with the cookie to restore the session.
4. `get_jwt` re-checks the user status and the refresh-token age (30 days), and deletes expired tokens.

The frontend identifies the `waiting` and `blocked` states by matching the exact backend messages `User not accepted yet` and `User is blocked` (`auth.service.ts`).

## 7. Services and widgets

A **service** is an integration (Open-Meteo, SoundCloud). A **widget** is one thing a service can show (current weather, a playlist).

### Backend contract (`services/traits.rs`)

Every service implements the `Service` trait:

| Method | Required | Purpose |
|--------|----------|---------|
| `name()` | yes | Stable identifier used in URLs and as the DB `provider` (for example `open_meteo`) |
| `label()` | yes | Human-readable name |
| `widgets()` | yes | List of `WidgetSpec` (id, name, description, params schema) |
| `fetch_widget(ctx, widget_id, params)` | yes | Returns the JSON for one widget |
| `auth()` | no | `AuthKind::None` (default) or `AuthKind::OAuth2(OAuthConfig)` |
| `identify(http, token)` | OAuth only | Returns the provider user id and metadata after connecting |
| `fill_options(ctx, widgets)` | no | Fills dynamic dropdown options, such as the user's playlists |

The `ParamSpec` list drives the frontend configuration form: name, type (`string`, `number`, `integer`), optional flag, `enum` options, default, min and max.

`ServiceCtx` carries the user id, the (decrypted, refreshed if needed) access token and the shared HTTP client. `ServiceError` maps to HTTP 500 with the error text, except `NotConnected`, which becomes 404 in `connection::build_ctx`.

`AuthKind::ApiKey` exists in the trait but is **not implemented**: `build_ctx` returns an error for it.

### Existing services

| Service | Auth | Widgets | Notes |
|---------|------|---------|-------|
| `open_meteo` | none | `current`, `forecast` | Geocodes a `city`, or uses `latitude` + `longitude`. Units: `celsius` or `fahrenheit`. Forecast takes `days` (default 5) |
| `soundcloud` | OAuth 2 + PKCE | `playlist` | Param `playlist_id`; the options list is filled from the user's playlists. Returns a SoundCloud embed player URL |

### OAuth flow

1. `POST /api/widgets/connect/{service}` creates a random `state` and a PKCE verifier, stores them in `PendingAuths` (10 min TTL) and returns the provider's authorize URL.
2. The browser is sent to the provider, which redirects to `/api/widgets/connect/{service}/callback`.
3. The callback validates `state`, exchanges the code (with the verifier), calls `identify`, encrypts the tokens with AES-256-GCM and stores them in `oauth_connections`, then redirects to `/profile?connected=<service>` (or `/profile?error=<reason>`).
4. When a widget is requested, `valid_access_token` decrypts the token and refreshes it if it expires within 60 seconds.

Credentials are read from `<SERVICE>_CLIENT_ID` and `<SERVICE>_CLIENT_SECRET` (service name upper-cased). The redirect URI is always `{API_URL}/widgets/connect/{service}/callback`.

### Adding a new service

**Backend**

1. Create `backend/src/services/providers/<name>.rs` with a struct that implements `Service`. Add response types in `backend/src/structs/` if needed.
2. Declare it in `services/providers/mod.rs`.
3. Register it in `Registry::new()` in `services/registery.rs`.
4. For OAuth, return `AuthKind::OAuth2(OAuthConfig { auth_url, token_url, scopes })`, implement `identify`, add `<NAME>_CLIENT_ID` / `<NAME>_CLIENT_SECRET` to `.env.example`, and register the redirect URI with the provider.

The service then shows up automatically in `/api/about.json` and in the catalog endpoints.

**Frontend**

1. Create a standalone component in `web/src/app/widget/<service>_<widget>/` that takes the signal inputs `params` and `refreshSecs` and re-fetches on that interval (see `open_meteo_current.ts`).
2. Add an entry to `FREE_WIDGET_REGISTRY` or `OAUTH_WIDGET_REGISTRY` in `widget/widget.registry.ts`, with the service name, widget id, default and minimum grid size, and `defaultRefreshSecs`. The `service` and `id` must match the backend.
3. Free widgets call `/api/widgets/free/...` (through `FreeWidgetService`, directly or via a wrapper like `OpenMeteoService`). Authenticated widgets use `WidgetService`.

## 8. Database

PostgreSQL, schema managed by Diesel migrations in `migrations/`. `backend/src/schema.rs` is generated.

```
users                          refresh_tokens                 oauth_connections
─────                          ──────────────                 ─────────────────
id UUID PK                     id UUID PK                     id UUID PK
admin_level BOOLEAN            user_id UUID → users (CASCADE) user_id UUID → users (CASCADE)
status TEXT                    token_hash TEXT                provider VARCHAR(255)
mail VARCHAR(255) UNIQUE       created_at TIMESTAMPTZ         provider_user_id TEXT
name VARCHAR(255)              (index on user_id)             access_token TEXT   (encrypted)
password_hash TEXT                                            refresh_token TEXT? (encrypted)
dashboard_map JSONB?                                          expires_at TIMESTAMPTZ
created_at TIMESTAMPTZ                                        metadata JSONB
                                                              (index on user_id)
```

Deleting a user cascades to their refresh tokens and OAuth connections.

### Changing the schema

```bash
cd backend
diesel migration generate <name>     # creates a folder in ../migrations (see diesel.toml)
# write up.sql and down.sql
diesel migration run                 # applies it and regenerates src/schema.rs
diesel migration redo                # sanity-check the down migration
```

Update the matching structs in `structs/db.rs` and the queries. Rebuild so the new migration is embedded. Test against PostgreSQL before merging.

## 9. Frontend

### Routing and guards (`app.routes.ts`, `auth.guards.ts`)

| Route | Guard | Page |
|-------|-------|------|
| `/` | guest only | Landing page |
| `/login`, `/register` | guest only | Auth form (same component, different mode) |
| `/demo` | none | Dashboard in free mode |
| `/dashboard` | authenticated | The user's dashboard |
| `/profile` | authenticated | Service connections (OAuth), logout, delete account |
| `/admin` | admin | User management (lazy-loaded) |
| `/waiting`, `/blocked` | matching account state | Status pages |
| `**` | none | Redirects to `/` |

### Session handling

`AuthService` keeps the access token and user in signals and exposes `isAuthenticated` and `isAdmin`. The app initializer calls `initialize()` before routing, so guards see the restored session. `auth.interceptor.ts` adds the `Authorization: Bearer` header to every request when a token exists.

The `verify()` method in `auth.service.ts` posts to `/api/auth/verify`, which does not match the backend (the verify endpoint is a `GET` reached from the email link). It is currently unused.

### Dashboard

`dashboard/shared.ts` is the core component, used by both `/dashboard` and `/demo`:

- It wraps **GridStack** (12 columns, row height 100px, float mode, drag handle `.widget-drag-handle`).
- Widgets are rendered dynamically with `NgComponentOutlet`, looked up in the widget registry by `service` + `widgetId`.
- A widget instance (`WidgetInstance` in `widget.types.ts`) stores `uid`, `service`, `widgetId`, `params`, `refreshSecs`, `locked`, and its grid position and size.
- In normal mode, layout changes are debounced and saved with `PUT /api/user/update-map`; the layout loads with `GET /api/user/get-map`.
- In **free mode** (`/demo`) only the no-auth registry and `catalog-free` endpoints are used and **nothing is persisted**.
- Dialogs: `add_widget_dialog` (pick service, widget, parameters), `modify_widget_dialog`, and `widget_config_form`, which builds a form from the catalog `ParamSpec` list.

### Themes

`ThemeService` supports `dark` (default), `light`, `kermit` and `go`, sets `data-theme` on `<html>`, swaps the favicon, and remembers the choice in `localStorage`. This is the only browser storage the app uses.

## 10. Docker, scripts and CI

### Dockerfile (3 stages)

1. `node:24-alpine`: installs dependencies and runs `npm run build`, producing `web/dist`.
2. `rust:1.98-bookworm`: copies `backend/` and `migrations/`, runs `cargo build --release`.
3. `rust:1.98.0-slim-bookworm` runtime: installs `ca-certificates`, copies the `dashboard` binary to `/usr/local/bin` and the Angular build to `/app/web/dist`. Exposes 8080 and runs `dashboard` from `/app`.

### Compose services

| Service | Image | Role |
|---------|-------|------|
| `app` | built from `Dockerfile` | The application. `SMTP_HOST` is set to `mailpit` here |
| `postgres` | `postgres:18` | Database with a health check and the `postgres_prod_data` volume |
| `seed` | `postgres:18` | One-shot: runs `seed.sql` through `psql` with the admin variables. Idempotent (`ON CONFLICT (mail) DO NOTHING`) |
| `mailpit` | `axllent/mailpit` | SMTP sink (`SMTP_PORT`) and web inbox (`MAILPIT_PORT`) |

### Scripts

| Script | Does |
|--------|------|
| `init` | Loads `.env`, starts PostgreSQL, runs `diesel migration run` from `backend/` against `localhost`, then runs the `seed` service |
| `run` | `docker compose build` then `docker compose up` (foreground) |
| `clean` | `docker compose down -v`, **deletes the database volume** |

### CI

`.github/workflows/mirror.yml` ("Docker Build Check") runs on pushes to `main`: it copies `.env.example` to `.env` and runs `docker compose build`. It checks that the image builds, and does not run tests.

## 11. Known limitations and gotchas

These come from reading the code. They are worth knowing before deploying or extending the project.

**Configuration and deployment**

- `FRONT_URL` and `API_URL` are **hardcoded to `http://localhost:8080`** in `backend/src/constants.rs`. They are used for the JWT `iss`/`aud`, verification links, OAuth redirect URIs and post-login redirects, so deploying under another host or port requires changing them (ideally reading them from the environment).
- The refresh cookie is `Secure`. Browsers generally accept it on `localhost`, but it will not work over plain HTTP on other hosts.
- `DATABASE_URL` in `.env.example` uses `postgres:${DATABASE_PORT}`. Inside the Compose network PostgreSQL always listens on 5432, so changing `DATABASE_PORT` (which only changes the published host port) breaks the `app` container unless the URL is adjusted.
- `MAILPIT_PORT` and `SMTP_PORT` are used for both the host and container side of the port mapping, so they should stay at Mailpit's defaults (8025 and 1025).
- `SMTP_HOST` is missing from `.env.example` (only Compose sets it).
- The mailer uses an unauthenticated, non-TLS SMTP transport (`builder_dangerous`). It is suitable for Mailpit only. A real SMTP provider needs TLS and credentials.
- `docker compose up` starts `seed` as soon as PostgreSQL is healthy, which can happen before the app has applied migrations. On a fresh database the seed may then fail with a missing `users` table. Use `./init`, or re-run `docker compose run --rm seed` once the app is up.
- `./init` requires Diesel CLI on the host.
- Migrations are embedded from `backend/migrations`, while the repository keeps them in `migrations/`. Docker handles this by copying, host builds need a symlink (see [section 4](#4-local-development)).
- `.dockerignore` mentions `compose.yml`, which does not exist in this repository (the file is `docker-compose.yml`).

**State and scaling**

- `PendingSignups` and `PendingAuths` are in-process memory. Pending registrations and in-flight OAuth connects are lost on restart and do not work across multiple instances.
- There is no rate limiting on login or registration.

**Code**

- `AuthKind::ApiKey` is declared but not implemented.
- `auth.service.ts` `verify()` is unused and does not match the backend endpoint.
- There are no backend tests, and CI only checks that the Docker image builds.
- There is no `LICENSE` file in the repository.
