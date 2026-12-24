# Madness (public brand: Synapse by Samanyolu AI)

Users see **Synapse** and the model **synapse-2**. `madness` is only the internal name (CLI, folders, services).

**Run your own AI service at home:** a ChatGPT-style website plus an OpenAI-compatible API, with the model on your own graphics card. It runs **Inkling 2 Mini** (Thinking Machines, Apache 2.0) on an RTX 5060 Ti.

[Install](#install) · [Use the API](#use-the-api) · [Day-to-day commands](#day-to-day) · [Try it on a Mac without a GPU](#developing-on-your-mac-optional)

```
 Internet ──HTTPS──► VPS (website, API, accounts, database)
                       ▲  private SSH tunnel on port 22 (the GPU box dials out, so no router changes)
                       │
                     GPU box at home (Fedora KDE + RTX 5060 Ti): runs the model
```

**What users get:** sign-up and login, streaming chat with code highlighting and a visible "thinking" section, saved conversations, automatic context compression at 80%, API keys, and a usage dashboard.
**What you get:** an admin page with stats, ban and plan controls, two plans with weekly allowances, automatic HTTPS, daily database backups, and one-command updates.

## What you need

| | |
|---|---|
| **A small VPS** | Ubuntu, Debian or Fedora with 1 GB of RAM and a public IP. It holds the website, accounts and database. |
| **A GPU computer** | Set up and tuned for an RTX 5060 Ti with 16 GB, 32 GB of system RAM and Fedora KDE. It can stay behind your home router. |
| **A domain** | Optional. You get a free address with HTTPS to start with. |

---

## Install

Code: **https://github.com/Parzival-Samanyolu/madness**

### Part A: the VPS (over SSH)

Any Ubuntu/Debian/Fedora VPS works, even 1 GB RAM. If it already runs Caddy, Madness adds one site file to it; otherwise it brings its own. Run:

```bash
curl -fsSL https://raw.githubusercontent.com/Parzival-Samanyolu/madness/main/install.sh | sudo bash -s vps
```

It asks for an admin email and password, then sets up the website at
`https://synapse.<your-ip-with-dashes>.sslip.io`. That's a free address that needs no sign-up, with real HTTPS.
Then run `sudo madness pair`. It prints a one-line HTTPS command to type on the GPU box.

Only ports **22, 80 and 443** are needed, which most VPSes (including Oracle Cloud) already allow.

### Part B: the GPU box (at its keyboard)

Follow **[docs/SETUP-FEDORA.md](docs/SETUP-FEDORA.md)**. It starts from a blank disk: USB stick, BIOS, Fedora KDE install, then the pairing command.

### Later: your own domain

Point the domain's DNS **A record** at the VPS IP, then on the VPS run:
```bash
sudo madness domain example.com
```

---

## Day-to-day

Run these on either machine (`madness help` lists them all):

| | |
|---|---|
| `madness status` | health of everything |
| `madness logs` | live logs |
| `sudo madness update` | pull the newest code from GitHub and restart |
| `madness bench` | how many users the GPU can serve at once |
| `sudo madness set LLM_PARALLEL 2` | more chats at once (GPU box) |
| `sudo madness backup` / `restore` | database backups (VPS, also daily at 04:00) |
| `sudo madness pair` | (re)connect a GPU box (VPS) |

**To change plans and limits**, edit `api/app/config.py` (`PLANS`), push, then run `sudo madness update` on the VPS.
The two plans, Neuron (`free`) and Myelin (`pro`), each set requests/minute, a weekly allowance, context size, answer length and parallel chats.
To change a user's plan, use the Admin page. Stripe billing has a stub ready in `api/app/routers/billing.py`.

## Use the API

It speaks the OpenAI Chat Completions format, so any OpenAI SDK or tool works. Create a key on your site's **API keys** page (it starts with `syn_sk_`), then:

```bash
curl https://<your-site>/v1/chat/completions \
  -H "Authorization: Bearer $SYNAPSE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model": "synapse-2", "messages": [{"role": "user", "content": "Write a haiku about GPUs"}]}'
```

Python and JavaScript examples are on your site's `/docs` page. Synapse is also built into [Xarı](https://github.com/Parzival-Samanyolu/xari-bulbul), a coding agent for desktop and terminal: paste your key under **Settings → Providers**.

## GPU capacity (RTX 5060 Ti, 16 GB)

- The model file is about 17.6 GB (4-bit), a bit more than the card's 16 GB, so the experts of some of its 24 layers live in system RAM (32 GB) and the rest stays on the GPU. Its image encoder is never loaded (`--no-mmproj`), so that memory goes to chats too.
- The rest of the GPU holds the **context pool**: 64k tokens for **one chat at a time**, with a full-precision (fp16) KV cache (about 2.2 GB, ~34 KB per token), so a chat reaches the plans' **64k**. The small pool leaves room to keep more of the model on the GPU, so answers are faster. Its middle layers run three times per token, so expect it a little slower per token than its 3.4B active parameters suggest; `madness bench` shows the real numbers.
- **One chat generates at a time**; other requests wait their turn.
- Half the KV memory for twice the context: `sudo madness set LLM_KV_TYPE q8_0` (8-bit cache) on the GPU box.
- Back to 2 chats x 128k at 8-bit: on the GPU box `sudo madness set LLM_KV_TYPE q8_0`, `LLM_PARALLEL 2`, then `sudo /opt/madness/install.sh fit 262144`; on the VPS `sudo madness set PLAN_CONTEXT_TOKENS 128000` so the plans match.
- The model itself handles up to 1M tokens; the 16 GB card is what limits the pool.
- Modes: `low` answers without thinking, `medium` thinks up to 4096 tokens, `high` thinks without a cap.
- Run `madness bench` to measure, then raise `LLM_PARALLEL` while "tok/s per user" stays above about 15.
- If the pool doesn't fit, the installer moves more experts to RAM, then tries smaller pools, on its own.
- **Updating from Qwen3.6:** `sudo madness update` on the GPU box downloads Inkling 2 Mini and fits it again by itself; then `sudo madness update` on the VPS for the 64k plans.
- **Back to Qwen3.6:** on the GPU box `sudo madness set LLM_MODEL unsloth/Qwen3.6-35B-A3B-GGUF:UD-Q4_K_M` plus `LLM_CTX 262144`, `LLM_CPU_MOE 28`, `LLM_TEMP 0.6`, `LLM_TOP_P 0.95`, `LLM_TOP_K 20`; on the VPS `sudo madness set MODEL_NAME qwen3.6-35b-a3b` and set the plans back to 64k.

## Developing on your Mac (optional)

```bash
./scripts/dev.sh          # mock model + API + website on http://localhost:5173 (admin@local.test / admin12345)
cd api && .venv/bin/python -m pytest
./scripts/mac-clean.sh    # deletes every downloaded dependency again, keeping only the code
```
No GPU, Docker or global installs are needed. Everything lives inside the project folder and the cleanup script removes it.

## Layout

```
api/                 FastAPI: auth, API keys, limits, chat + compression, OpenAI-compatible /v1, admin
  migrations/        database schema changes (applied automatically on start)
web/                 React website (built into the Caddy image)
mock-llm/            fake model server for development and tests
deploy/Caddyfile     HTTPS + routing on the VPS
docker-compose.vps.yml / docker-compose.gpu.yml
install.sh           installer for both machines
bin/madness          the control command
scripts/             pairing server, benchmark, dev and cleanup scripts
docs/SETUP-FEDORA.md blank-disk guide for the GPU box
```

## Security notes

- Passwords are hashed with argon2. API keys and sessions are stored only as keyed hashes, and keys are shown once.
- The GPU box opens **no ports**. The model listens on 127.0.0.1 and is reached only through an outgoing SSH tunnel.
  On the VPS the tunnel user `madness-tunnel` has no shell and may only open that one tunnel port.
- Login and sign-up are rate-limited per IP. Banning a user logs them out everywhere.
- To close sign-ups: `sudo madness set SIGNUPS_OPEN false`. Admins can still add accounts (Admin › Users › Add user, with a one-time password) and delete them (open a user › Delete user).
- Pairing runs over HTTPS with a one-time code that expires after 15 minutes.

## Roadmap

- **Manage the GPU box from the admin panel.** A small service on the GPU box keeps a connection to the VPS and
  waits for commands, so the box can be run without being in the room: change the context and the number of chats,
  restart the model, update it (`madness update`), and see its logs, GPU memory and temperature. It accepts only a
  fixed list of commands, never a free shell. The VPS can't reach the box today (it only sees the model through the
  tunnel), so this needs one install on the box itself the next time someone is at it.
