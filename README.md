# Cycling coach bot

Personal Telegram bot: Garmin (via `garmin_mcp`) + Zwift + Claude Agent SDK.
Auto-analysis after each ride, `/summary` with charts, weekly `/plan` as a zip of `.zwo` files.

## Server setup (Ubuntu/Debian)

```bash
# 1. runtime
sudo apt install -y nodejs npm fonts-dejavu-core   # Node >= 20; fonts are needed for chart rendering
curl -LsSf https://astral.sh/uv/install.sh | sh    # provides uvx for garmin_mcp

# 2. code
sudo mkdir -p /opt/cycling-coach-bot && sudo chown $USER /opt/cycling-coach-bot
cp -r . /opt/cycling-coach-bot && cd /opt/cycling-coach-bot
npm ci && npm run build

# 3. Garmin login once (interactive, handles MFA; tokens go to ~/.garminconnect)
uvx --python 3.12 --from git+https://github.com/Taxuspt/garmin_mcp garmin-mcp-auth

# 4. Claude auth with your subscription
claude setup-token          # copy token into CLAUDE_CODE_OAUTH_TOKEN

# 5. config
cp .env.example .env && chmod 600 .env && $EDITOR .env
#   TELEGRAM_BOT_TOKEN  – from @BotFather
#   TELEGRAM_CHAT_ID    – your chat id (send a message to @userinfobot)
#   ZWIFT_USERNAME/PASSWORD – optional; enables /events, /race, events in /plan

# 6. run
npm start                                    # foreground test
sudo cp deploy/coach-bot.service /etc/systemd/system/   # edit User/paths first
sudo systemctl enable --now coach-bot && journalctl -u coach-bot -f
```

On first start the bot backfills ~200 activities from Garmin (no analysis spam), then polls every 10 min.

## Commands
| | |
|---|---|
| auto | new ride → zones chart + analysis |
| `/analyze [n]` | analyse latest (or n-th latest) activity |
| `/summary [week\|month\|year]` | charts: volume, PMC (CTL/ATL/TSB), power curve, HR + power zones, load focus, FTP trend + coach summary |
| `/plan [wishes]` | week plan from next Monday, zip of `.zwo`, recommended Zwift events |
| `/workout [desc]` | one `.zwo` for today |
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
- Zwift API is unofficial and may break; everything Zwift-related degrades gracefully. Public events endpoint covers only ~10h ahead; longer windows need the login.
- Claude only gets read-only Garmin tools (`get_*`, `count_*`) plus the bot's own `coach` tools; no shell/file access.
- Claude usage counts against your subscription limits.
