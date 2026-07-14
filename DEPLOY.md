# Deploying Avatar to Render

## Prerequisites

- Render account at render.com
- Supabase project with `messages` table (see README)
- OpenAI API key
- (Optional) Pushover account for push notifications

## One-time setup

### 1. Push your code to GitHub

```bash
git init
git add .
git commit -m "Initial Avatar build"
gh repo create avatar --public --push
```

### 2. Create a Web Service on Render

1. Go to [dashboard.render.com](https://dashboard.render.com) → **New** → **Web Service**
2. Connect your GitHub repo
3. Configure:
   - **Name**: `avatar` (or any unique name)
   - **Runtime**: **Docker**
   - **Dockerfile path**: `./Dockerfile`
   - **Docker context**: `.` (repo root)
   - **Region**: pick the region closest to your Supabase DB
4. Click **Create Web Service**

### 3. Set Environment Variables

In Render dashboard → your service → **Environment**, add:

| Variable | Value |
|---|---|
| `OPENAI_API_KEY` | `sk-proj-…` |
| `SUPABASE_URL` | `https://<project>.supabase.co` |
| `SUPABASE_KEY` | Supabase service role key |
| `ADMIN_PASSWORD` | Your chosen admin password |
| `OWNER_NAME` | `Shivang Pathak` |
| `PUSHOVER_USER` | Pushover user key (optional) |
| `PUSHOVER_TOKEN` | Pushover app token (optional) |
| `SESSION_SECRET` | Long random string |
| `MODEL` | `gpt-4o-mini` |
| `COOKIE_SECURE` | `1` |

### 4. Deploy

Click **Deploy**. The build takes ~5 minutes on the first run.

### 5. Verify

Visit your Render URL (e.g. `https://avatar-xxxx.onrender.com`):
- `/` → Visitor chat
- `/admin` → Admin dashboard (login with `ADMIN_PASSWORD`)
- `/health` → `{"status":"ok","owner":"Shivang Pathak"}`

## Custom Domain

Render dashboard → service → **Settings** → **Custom Domain** → add your domain → add a CNAME pointing to your Render URL.

## Region selection

| Supabase region | Render region |
|---|---|
| `ap-south-1` (Mumbai) | Singapore |
| `us-east-1` (N. Virginia) | Ohio |
| `us-west-1` (Oregon) | Oregon |
| `eu-west-1` (Ireland) | Frankfurt |

## Free tier note

Render free tier spins down after 15 min of inactivity (~30s cold start). Upgrade to Starter ($7/mo) for always-on.

## Updates

Push to your connected branch → Render auto-deploys.
