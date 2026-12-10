# Deploy Trex AI for free (Render + Cloudflare Pages)

This deployment runs the backend on Render's free Docker plan and the frontend on
Cloudflare Pages. No credit card is required for either service.

## Architecture

- **Render free web service** (Docker, Singapore, 512 MB RAM)
  - One process: gateway + auth + project + file + terminal + payment
  - One process: AI service (LangChain/OpenRouter)
  - Local Redis inside the container (no external Redis needed)
  - MongoDB Atlas and Firebase stay external (already configured)
- **Cloudflare Pages**: static frontend built with Vite

Memory check performed locally: merged core ~147 MB + AI ~117 MB, well under 512 MB.

## Prerequisites

1. GitHub account (Render deploys from a Git repository).
2. Render account: https://dashboard.render.com/register (no card).
3. Cloudflare account: https://dash.cloudflare.com/sign-up (for Pages).
4. In MongoDB Atlas: **Network Access** must allow `0.0.0.0/0`
   (Atlas -> Security -> Network Access -> Add IP Address -> Allow access from anywhere).
   Without this, the Render backend cannot reach the database.

## Step 1: Push the backend to GitHub

The repository is already initialized locally in `Trex.ai\Backend`.
Create an **empty** repository on GitHub (no README), then run:

```powershell
cd "C:\Users\Parmeshwar\OneDrive\Desktop\Trex.ai\Backend"
git branch -M main
git remote add origin https://github.com/<YOUR_GITHUB_USER>/trex-ai-backend.git
git push -u origin main
```

Git Credential Manager will open a browser to sign in to GitHub.

Files containing secrets (`.env`, `serviceAccountKey.json`, `node_modules`) are
excluded by `.gitignore` and `.dockerignore`. Never commit them.

## Step 2: Create the Render service (Blueprint)

1. Render Dashboard -> **New +** -> **Blueprint**.
2. Connect the `trex-ai-backend` repository.
3. Render reads `render.yaml` and asks for these environment variables:

| Variable | Where to get the value |
|---|---|
| `MONGODB_URI` | `Backend\services\auth\.env` |
| `OPENROUTER_API_KEY` | `Backend\services\ai\.env` |
| `RAZORPAY_KEY_ID` | `Backend\services\payment\.env` |
| `RAZORPAY_KEY_SECRET` | `Backend\services\payment\.env` |
| `FIREBASE_SERVICE_ACCOUNT` | Minified JSON, see command below |
| `FRONTEND_URL` | Use `https://placeholder.pages.dev` for now; you will change it in Step 5 |

**Firebase service account as one line** (copy to clipboard, paste into the Render value field):

```powershell
$json = Get-Content "C:\Users\Parmeshwar\OneDrive\Desktop\Trex.ai\Backend\services\auth\serviceAccountKey.json" -Raw |
  ConvertFrom-Json | ConvertTo-Json -Depth 10 -Compress
$json | Set-Clipboard
```

4. Click **Apply**. Render builds the Docker image and deploys.
5. Wait for the status to become **Live**, then open the service URL,
   for example `https://trex-ai-api.onrender.com/`.
   It should return: `{"message":"hello from gateway"}`.

> Free services sleep after 15 minutes without traffic. The first visit after
> sleep takes about a minute to wake up. This is normal on the free plan.

## Step 3: Build and deploy the frontend on Cloudflare Pages

1. In `Frontend\.env`, set both URLs to your Render URL:

```
VITE_SERVER_URL=https://trex-ai-api.onrender.com
VITE_TERMINAL_SERVICE_URL=https://trex-ai-api.onrender.com
```

2. Build:

```powershell
cd "C:\Users\Parmeshwar\OneDrive\Desktop\Trex.ai\Frontend"
npm run build
```

3. Cloudflare Dashboard -> **Workers & Pages** -> **Create** -> **Pages** ->
   **Upload assets** -> project name `trex-ai` -> upload the `Frontend\dist` folder.
4. Cloudflare gives you a URL like `https://trex-ai.pages.dev`. Open it.

## Step 4: Connect the two (important)

1. In Render -> your service -> **Environment**, edit `FRONTEND_URL`
   (and `/etc/secrets` placeholder if present) to the exact Cloudflare URL,
   for example `https://trex-ai.pages.dev` (no trailing slash).
2. Choose **Save, rebuild, and deploy**.
3. Wait for the redeploy to finish.

This value controls CORS and the cross-site session cookie, so it must match the
frontend URL exactly.

## Step 5: Test

1. Open the Pages URL.
2. Sign in with Firebase (Google).
3. Create/open a project and start the terminal.
4. If login or terminal fails, check:
   - Render logs: Dashboard -> service -> **Logs**.
   - Atlas Network Access allows `0.0.0.0/0`.
   - `FRONTEND_URL` exactly matches the Pages origin (scheme + host).
   - The Render service is awake (first request may take ~1 minute).

## Troubleshooting

- **502 / service waking**: wait 60 seconds and reload; free services sleep.
- **CORS error**: `FRONTEND_URL` on Render does not match the Pages URL.
- **Login works but session is lost**: cookies require HTTPS and exact origin;
  make sure you use the `https://...pages.dev` URL, not an IP or http URL.
- **Terminal disconnects**: free instances restart; reopen the terminal.
- **Build fails on Render**: open the build log; usually a missing env var
  (`RAZORPAY_KEY_ID`/`SECRET` are required at startup by the payment service).
- **Out of memory**: the container should use ~350 MB. If Render restarts it,
  check logs for a runaway process.

## Security notes

- The terminal WebSocket now authenticates with the Redis session cookie and
  ignores any user ID sent by the browser.
- The PTY no longer inherits server secrets (MongoDB URI, API keys).
- If any key was exposed while the old AWS deployment was running, rotate the
  OpenRouter and Razorpay keys and redeploy with the new values.
