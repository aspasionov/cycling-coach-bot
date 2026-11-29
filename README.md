# Cycling coach bot

Personal Telegram bot: Garmin (via `garmin_mcp`) + Zwift + Claude Agent SDK.
Auto-analysis after each ride, `/summary` with charts, weekly `/plan` as a zip of `.zwo` files.

## Run with Docker (recommended)

Needs only Docker + Docker Compose on the server.

```bash
# 1. config
cp .env.example .env && chmod 600 .env
nano .env
```

| Variable | Required | Where to get it |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | yes | @BotFather → `/newbot` |
| `TELEGRAM_CHAT_ID` | yes | @userinfobot → your `Id` |
| `CLAUDE_CODE_OAUTH_TOKEN` | yes | `claude setup-token` (Pro/Max subscription; run on any machine with a browser) |
| `ZWIFT_USERNAME` / `ZWIFT_PASSWORD` | no | enables `/events`, `/race`, events in `/plan` (use a dedicated password) |
| `CLAUDE_MODEL` | no | default `claude-sonnet-5-5` (keep Sonnet on Pro) |
| `TZ` | no | default `Europe/Kyiv` |

Do **not** set `ANTHROPIC_API_KEY` — it overrides the subscription token and bills the API.
`GARMIN_MCP_*` and `DB_PATH` are set by docker-compose, leave them out of `.env`.

```bash
# 2. build
docker compose build

# 3. Garmin login once (interactive, asks email / password / MFA code).
#    Tokens are stored in the `garmin-tokens` volume, valid ~6 months — repeat this when they expire.
docker compose run --rm bot garmin-mcp-auth

# 4. start
docker compose up -d
docker compose logs -f        # expect "coach bot started"
```

Then open your bot in Telegram, press **Start**, send `/help`.
On first start the bot backfills ~200 activities from Garmin (no analysis spam), then polls every 10 min.

### Everyday commands
```bash
docker compose logs -f --tail 100        # logs
docker compose restart                   # after editing .env
git pull && docker compose up -d --build # update code
docker compose down                      # stop (data stays in volumes)
```

### Data (named volumes)
| Volume | Contents |
|---|---|
| `coach-data` | SQLite: activities, profile, goals, notes |
| `garmin-tokens` | Garmin OAuth tokens |
| `claude-sessions` | Claude conversation history for `/ask` |

Backup: `docker compose cp bot:/app/data/coach.db ./coach-backup.db`

### Troubleshooting
| Symptom | Fix |
|---|---|
| `ZodError ... TELEGRAM_BOT_TOKEN` | field missing in `.env` |
| Garmin `401` / login errors | `docker compose run --rm bot garmin-mcp-auth` again |
| `Claude: error_...` / limit messages | subscription limit hit — wait for reset, or disable briefing `/settings briefing off` |
| bot silent | wrong `TELEGRAM_CHAT_ID`, or you never pressed Start in the bot chat |

## Run without Docker

```bash
sudo apt install -y nodejs npm fonts-dejavu-core build-essential python3   # Node >= 20
curl -LsSf https://astral.sh/uv/install.sh | sh
uvx --python 3.12 --from git+https://github.com/Taxuspt/garmin_mcp garmin-mcp-auth
cp .env.example .env && chmod 600 .env && nano .env
rm -rf node_modules && npm ci && npm run build   # never reuse node_modules copied from macOS
npm start
```
For autostart see `deploy/coach-bot.service` (systemd; edit `User` and paths).

## Commands
| | |
|---|---|
| auto | new ride → captioned charts (timeline power/HR/cadence, zones, ride power curve, comparison) + analysis |
| `/analyze [n]` | same as auto, for latest (or n-th latest) activity |
| `/summary [week\|month\|year]` | charts: volume, PMC (CTL/ATL/TSB), power curve, HR + power zones, load focus, FTP trend + coach summary |
| `/plan [wishes]` | week plan from next Monday: captioned charts (week TSS by day, CTL/ATL/TSB projection, Zwift-style workout profiles, intensity split) + zip of `.zwo` + recommended Zwift events |
| `/workout [desc]` | one `.zwo` for today: captioned charts (Zwift-style profile with watts, time in power zones, impact on form) + how to ride it + fueling |
| `/form` | readiness (HRV, sleep, body battery, TSB) |
| morning briefing | `/form` + today's events, at `/settings briefing 07:30` |
| `/events [race\|group\|workout\|tt]` | Zwift events matching your category |
| `/race <eventId>` | race strategy + warm-up `.zwo` |
| `/ftp` | FTP: profile vs Garmin vs power curve vs Zwift |
| `/goal <text>` | goals that shape the plan |
| `/ask`, plain text | chat with context (`/new` resets) |
| `/settings` | briefing time, hours/week, days, indoor/outdoor, FTP, weight |
| `/sync` | pull more history |

`.zwo` files go to `Documents/Zwift/Workouts/<ZwiftID>/`, then restart Zwift → Custom Workouts.

## Dev
```bash
npm run dev            # watch mode
npm test               # zwo builder + PMC tests
npm run charts:preview # render all charts from fixtures into out/
```

## Notes
- Garmin access goes through [garmin_mcp](https://github.com/Taxuspt/garmin_mcp) (unofficial Garmin Connect API).
- Zwift API is unofficial and may break; everything Zwift-related degrades gracefully. Public events endpoint covers only ~10h ahead; longer windows need the login.
- Claude only gets read-only Garmin tools (`get_*`, `count_*`) plus the bot's own `coach` tools; no shell/file access.
- Claude usage counts against your subscription limits.
