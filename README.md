# Dashboard

A personal web dashboard that brings the services you use into one customizable page. Add widgets, drag them around a grid, resize them, and your layout is saved to your account.

Dashboard ships as a single Docker stack: a Rust (Actix Web) API that also serves an Angular single-page app, backed by PostgreSQL.

## Features

- **Drag-and-drop widget grid**: add, move, resize, lock, edit and remove widgets. The layout is saved automatically.
- **Widgets from several services**
  - **Open-Meteo**: current weather and a multi-day forecast for any city (no account needed).
  - **SoundCloud**: play one of your playlists (connect your SoundCloud account from your profile).
- **Accounts with email verification**: sign up, confirm your email, then wait for an admin to approve the account.
- **Admin panel**: list and search users, approve, or block them.
- **Try it without an account**: the `/demo` page lets anyone use the free widgets. Nothing is saved.
- **Four themes**: dark, light, kermit and go.
- **Interactive API docs**: Swagger UI is served by the app itself.

## Quick start

### Requirements

- [Git](https://git-scm.com/)
- [Docker](https://docs.docker.com/get-docker/) with Docker Compose
- [Diesel CLI](https://diesel.rs/guides/getting-started) with PostgreSQL support, only if you use the `./init` script below
- [Rust](https://www.rust-lang.org/tools/install), only to generate the admin password hash

### 1. Clone the repository

```bash
git clone https://github.com/Armel-P/Dashboard.git
cd Dashboard
```

### 2. Configure the environment

```bash
cp .env.example .env
```

Then edit `.env`. At a minimum, replace these values:

| Variable | What to put |
|----------|-------------|
| `POSTGRES_PASSWORD` | A strong database password |
| `SECRET` | A long random string, used to sign login tokens |
| `TOKEN_ENCRYPTION_KEY` | 64 hex characters, for example from `openssl rand -hex 32` |
| `ADMIN_MAIL`, `ADMIN_NAME` | The first admin account |
| `ADMIN_PASSWORD_HASH` | Argon2 hash of the admin password (see below) |

Generate the admin password hash and paste it into `.env`, **keeping the single quotes** (the hash contains `$`):

```bash
cd backend
cargo run --bin hash_password -- --hash 'your-password'
```

The full list of variables is in [Configuration](#configuration).

> **Security:** `.env` is git-ignored. Never commit it, and never reuse the example placeholders outside local development.

### 3. Initialize and start

```bash
./init   # starts PostgreSQL, applies migrations, creates the admin account
./run    # builds the image and starts the whole stack
```

Without Diesel CLI, you can do the same with Docker only. The app applies migrations when it starts, so seed the admin after it is up:

```bash
docker compose up -d --build
docker compose run --rm seed
```

### 4. Open the app

| URL | What |
|-----|------|
| http://localhost:8080 | Dashboard |
| http://localhost:8080/demo | Try the free widgets without an account |
| http://localhost:8080/api/docs/swagger-ui/ | API documentation (Swagger UI) |
| http://localhost:8025 | Mailpit inbox (catches the verification emails) |

Log in with the admin email and password from your `.env`.

### Stop and clean up

```bash
docker compose down        # stop the stack, keep the data
./clean                    # stop the stack AND delete the database volume
```

## Using Dashboard

1. **Register** with an email, a name and a password.
2. **Confirm your email** using the link you receive. The link is valid for 5 minutes. In the default setup, emails land in Mailpit at http://localhost:8025.
3. **Wait for approval.** New accounts start in a *waiting* state until an admin approves them from the `/admin` page. Blocked accounts cannot sign in.
4. **Add widgets** from the dashboard with the add button, pick a service and a widget, and fill in its options (for example a city for the weather).
5. **Connect services** that need an account (SoundCloud) from your profile page.

## Configuration

All configuration is done through environment variables, read from `.env`.

| Variable | Description |
|----------|-------------|
| `SERVER_HOST` | Interface the web server binds to (`0.0.0.0` in Docker) |
| `SERVER_PORT` | Port the web server listens on (default `8080`) |
| `POSTGRES_PASSWORD` | Password of the `dashboard` PostgreSQL user |
| `DATABASE_PORT` | Port PostgreSQL is published on. Keep the default `5432` unless you also adapt `DATABASE_URL` |
| `DATABASE_URL` | PostgreSQL connection URL used by the app |
| `SMTP_PORT` | SMTP port (default `1025`, Mailpit) |
| `SMTP_FROM` | Sender of verification emails |
| `MAILPIT_PORT` | Mailpit web UI port (default `8025`) |
| `ADMIN_MAIL`, `ADMIN_NAME` | Identity of the seeded admin account |
| `ADMIN_PASSWORD_HASH` | Argon2 hash of the admin password |
| `SECRET` | Key used to sign access tokens (JWT) |
| `TOKEN_ENCRYPTION_KEY` | AES-256 key (64 hex characters) used to encrypt stored third-party tokens |
| `SOUNDCLOUD_CLIENT_ID`, `SOUNDCLOUD_CLIENT_SECRET` | Credentials of your SoundCloud app |
| `RUST_LOG` | Log level (`info`, `debug`, ...) |

### Enabling SoundCloud

1. Create an app in the SoundCloud developer portal.
2. Register this redirect URI: `http://localhost:8080/api/widgets/connect/soundcloud/callback`
3. Put the client ID and secret in `.env` and restart the stack.

The SoundCloud widget stays unavailable until these are set. The Open-Meteo widgets need no configuration.

## API

The API lives under `/api`. Interactive documentation is available at `/api/docs/swagger-ui/`, and the raw OpenAPI document at `/api/docs/openapi.json`.

Two unauthenticated endpoints are handy for monitoring:

- `GET /api/health` returns `{"status":"ok"}`
- `GET /api/about.json` returns the server time and the list of available services and widgets

## Documentation

- [DEVELOPMENT.md](DEVELOPMENT.md): architecture, local development, how to add a widget, design decisions, known limitations
- [Docker.md](Docker.md): Docker command reference

## Contributing

Bug reports and pull requests are welcome. Please read [DEVELOPMENT.md](DEVELOPMENT.md) first, keep migrations, configuration and code consistent with each other, and describe what you changed and how you tested it in your pull request.
