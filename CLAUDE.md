# Voice AI Agent — Assisted Matchmaking Service

## Project Overview
A full-stack AI voice agent + landing website for **Assisted** — a premium matchmaking service.
Callers dial a Twilio number, speak to an AI agent (Aria) powered by OpenAI Realtime API with
ElevenLabs TTS voice, and can book consultations or get answers about the service.

---

## Tech Stack
| Layer | Technology |
|-------|-----------|
| Server | Node.js v22 (portable) + Express |
| WebSockets | `ws` library |
| Voice STT + LLM | OpenAI Realtime API (`gpt-4o-realtime-preview`) |
| Voice TTS | ElevenLabs streaming API (`ulaw_8000` → Twilio) |
| Phone / PSTN | Twilio Programmable Voice |
| Tunnel (dev) | ngrok v3 |
| Frontend | Vanilla HTML/CSS/JS (`/public`) |

---

## Credentials & Keys (all in `.env`)
```
OPENAI_API_KEY          = (in .env)
TWILIO_ACCOUNT_SID      = (in .env)
TWILIO_AUTH_TOKEN       = (in .env)
TWILIO_PHONE_NUMBER     = (in .env)
ELEVENLABS_API_KEY      = (in .env)
ELEVENLABS_VOICE_ID     = (in .env)
ELEVENLABS_MODEL_ID     = eleven_turbo_v2
```

---

## Architecture / Call Flow
```
Caller dials +1 (507) 609-9849
  └─▶ Twilio receives call
        └─▶ POST /incoming-call  (TwiML: <Connect><Stream url="wss://host/media-stream"/>)
              └─▶ WebSocket /media-stream
                    └─▶ realtimeBridge.js
                          ├─▶ OpenAI Realtime API (STT + GPT-4o, text output only)
                          │     └─▶ response.text.done  ─▶  ElevenLabs TTS (ulaw_8000 stream)
                          │                                        └─▶ audio chunks ─▶ Twilio ─▶ Caller
                          └─▶ function calls (book_consultation, check_available_slots)
                                └─▶ bookingStore.js (in-memory, resets on restart)
```

---

## Project File Structure
```
Voice AI Agent/
├── server.js                   # Express + HTTP + WebSocket server (port 3000)
├── package.json                # Dependencies: express, ws, dotenv
├── .env                        # All secrets (never commit)
├── CLAUDE.md                   # This file
├── public/
│   ├── index.html              # Assisted landing page (green + gold theme)
│   ├── style.css               # Full CSS (Fraunces serif + Inter sans)
│   └── script.js               # Smooth scroll + copy-to-clipboard
└── src/
    ├── twilioHandler.js        # Generates TwiML response for incoming calls
    ├── realtimeBridge.js       # OpenAI ↔ Twilio WebSocket bridge + ElevenLabs TTS
    ├── agentPrompt.js          # Aria's system prompt + tool definitions
    └── bookingStore.js         # In-memory booking store (AS-1001, AS-1002, ...)
```

---

## Starting the Dev Server (every session)

### Step 1 — Start the Node server
```powershell
powershell -ExecutionPolicy Bypass -File "C:\Users\dhruv.chaudhary\AppData\Local\Temp\start_server.ps1"
```
Listens on **http://localhost:3000**

### Step 2 — Start ngrok tunnel
```powershell
powershell -ExecutionPolicy Bypass -File "C:\Users\dhruv.chaudhary\AppData\Local\Temp\setup_tunnel.ps1"
```

### Step 3 — Re-wire Twilio webhook (needed each time ngrok URL changes)
```powershell
powershell -ExecutionPolicy Bypass -File "C:\Users\dhruv.chaudhary\AppData\Local\Temp\configure_twilio.ps1"
```

### All three scripts are saved at:
- `%TEMP%\start_server.ps1`
- `%TEMP%\setup_tunnel.ps1`
- `%TEMP%\configure_twilio.ps1`

---

## Node.js Installation (portable, no admin needed)
- **Path:** `C:\Users\dhruv.chaudhary\AppData\Local\nodejs-portable\`
- **Version:** v22.14.0 LTS
- **npm:** 10.9.2
- Installed via PowerShell `Invoke-WebRequest` (no MSI/admin required)

## ngrok Installation (portable)
- **Path:** `C:\Users\dhruv.chaudhary\AppData\Local\ngrok\ngrok.exe`
- **Version:** 3.37.2
- **Auth token:** configured in `%USERPROFILE%\AppData\Local\ngrok\ngrok.yml`
- Free plan URL changes on every restart — re-run scripts above to update

---

## Figma MCP Setup
Token is saved in `C:\Users\dhruv.chaudhary\.claude\settings.json`:
```json
{
  "mcpServers": {
    "figma": {
      "command": "npx",
      "args": ["-y", "figma-developer-mcp", "--stdio"],
      "env": { "FIGMA_API_TOKEN": "figd_your_token_here" }
    }
  }
}
```
**Figma file:** `https://www.figma.com/design/OR9YE7l6OOREleXGF3lyQa/Assisted-Visibility-in-BM`
**Key frame:** node `637-2677` (Phase 1 Designs canvas)
To use: restart Claude Code after settings change → Figma MCP tools appear automatically.

---

## Voice Agent — Aria
- **Persona:** Aria, AI matchmaking advisor for Assisted
- **STT:** OpenAI Realtime API (Whisper, g711_ulaw input)
- **LLM:** GPT-4o Realtime, `modalities: ['text']` (text-only output)
- **TTS:** ElevenLabs `/v1/text-to-speech/{voiceId}/stream?output_format=ulaw_8000`
- **Turn detection:** Server VAD (silence 600ms)
- **Tools:**
  - `book_consultation` → saves to bookingStore, returns `AS-XXXX` confirmation
  - `check_available_slots` → returns available time slots for a given date

### Greeting trigger
On WebSocket open, sends a user message: *"Greet the caller warmly and briefly introduce Assisted and what you can help with."*

---

## Services / Plans (Aria knows these)
| Plan | Price | Key feature |
|------|-------|-------------|
| Profile Boost | $99 one-time | Visibility boost + profile rewrite |
| Assisted Basic | $199/month | Dedicated RM + 2 introductions/month |
| Assisted Premium | $399/month | Senior RM + 4 introductions/month + coaching |
| Elite Concierge | Custom | Unlimited introductions + in-person dates |

---

## Debug Endpoints
| URL | Description |
|-----|-------------|
| `http://localhost:3000` | Landing website |
| `http://localhost:3000/bookings` | JSON list of all booked consultations |
| `http://localhost:4040` | ngrok inspector (live request logs) |

---

## Website Design
- **Brand:** Assisted (premium matchmaking)
- **Tagline:** "Match 3× Faster with a Dedicated Relationship Manager" (from Figma)
- **Colors:** Deep green `#1a6b45` + warm gold `#c9a535`
- **Fonts:** Fraunces (serif headings) + Inter (body)
- **Sections:** Nav → Hero + RM Card → Trust Bar → Why Assisted (compare) → Plans → How It Works → Success Stories → FAQ → CTA Banner → Footer

---

## Common Tasks

### Restart everything after a reboot
```
1. Run start_server.ps1
2. Run setup_tunnel.ps1
3. Run configure_twilio.ps1
4. Open http://localhost:3000
```

### Change the AI voice
Update `ELEVENLABS_VOICE_ID` in `.env` — find IDs at elevenlabs.io → Voices.

### Change the agent persona / services
Edit `src/agentPrompt.js` — update `SYSTEM_PROMPT` and `TOOLS` array, then restart server.

### View live call logs
Check the terminal running `start_server.ps1` — all `[OpenAI]`, `[Twilio]`, `[ElevenLabs]` events are logged.
