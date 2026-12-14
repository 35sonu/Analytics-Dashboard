# Deployment Guide

## Invoice workspace

Use a dedicated PostgreSQL database. It holds browser sessions, view settings, and private document bytes. Deleting
an upload removes the document and its invoice in the same database operation.
There is no public bucket or document URL.

For local development, install Node 22 and PostgreSQL. Add Poppler
(`pdftotext`, `pdftoppm`) and Tesseract with English language data to the API
process's PATH for local extraction. Without the tools, upload and manual
review still work. Only local extraction runs. Digital PDF extraction reads
up to ten pages and scanned PDF OCR reads up to three pages.

1. Run `npm ci` at the repository root. Set `DATABASE_URL` to the dedicated
   database, `WORKSPACE_MODE=true`, and `WORKSPACE_ORIGIN=http://localhost:3000`.
   Run `npm run db:push -w api`, `npm run build -w api`, and
   `npm run start -w api`. The API defaults to port 3001.
2. In a second terminal, set `NEXT_PUBLIC_WORKSPACE_MODE=true` and
   `WORKSPACE_API_URL=http://localhost:3001`, then run `npm run dev -w web`.
   Open `http://localhost:3000` to start a browser workspace. Keep static/demo flags
   unset for the private frontend.

For HTTPS hosting, create a private-workspace PostgreSQL database on Neon
and deploy a Docker web service on Render from the repository root using
`apps/api/Dockerfile.workspace`. Set the database URL with SSL as the service's
`DATABASE_URL`. Set `WORKSPACE_ORIGIN` to the exact HTTPS origin of the frontend,
and configure `/health` as the health check. The image includes Poppler and
Tesseract, and applies non-destructive schema updates at startup.

Create a separate Vercel Next.js project using `apps/web` as its root. Use
Node.js 22 and include files outside the root directory for the workspace
lockfile. Set `NEXT_PUBLIC_WORKSPACE_MODE=true` and `WORKSPACE_API_URL` to
the Render API's HTTPS origin. The Next.js rewrite keeps browser requests
and the HTTP-only session cookie on the frontend origin. Configure the same
exact frontend origin in the API before testing uploads.

The dashboard opens without sign-in. A browser cookie restores the same workspace on that browser. Clearing the cookie starts a fresh workspace. CSV uploads populate the dashboard and chat immediately. They support multi-row invoice datasets and the two-column field/value layout. CSV dates accept ISO or day/month/year, and amounts without an ISO currency are shown as unspecified. The sample dataset is bundled with the API and read through a shared sample workspace. Visitors can switch between sample analytics and their own uploads. The public GitHub Pages preview continues
to use synthetic data. Its deployment steps are below.

## GitHub Pages

The public GitHub Pages build uses the existing Next.js dashboard and a
snapshot of 60 synthetic invoices. Search, filtering, pagination, charts,
and typed invoice questions run in the browser.

To rebuild from the repository root, set `NEXT_PUBLIC_STATIC_DEMO=true`,
`NEXT_PUBLIC_DEMO_MODE=true`, and `DEMO_BASE_PATH=/Analytics-Dashboard`.
Run `npm ci` and `npm run build -w web`. Publish the contents of
`apps/web/out` to the root of the `gh-pages` branch with an empty
`.nojekyll` file next to `index.html`.

## Public resume demo

The demo uses Vercel Hobby for the Next.js frontend, a Render Free web service
for Express, and a dedicated Neon Free PostgreSQL database. The Python service
is optional for local development. Demo mode answers supported typed
questions from the synthetic invoice snapshot.

1. In [Neon](https://console.neon.tech/), create a Free project and create a
   database named `invoice_demo`. In **Connect**, select that database, turn
   off connection pooling, and copy the connection string with SSL enabled.
2. In [Render](https://dashboard.render.com/), select **New → Blueprint**,
   connect `35sonu/Analytics-Dashboard`, and select the branch containing
   `render.yaml`. Enter the Neon connection string in the `DATABASE_URL`
   environment field and deploy the Free API. The Blueprint runs Prisma
   schema setup and the synthetic seed before starting Express. Check
   `/health` and `/api/stats` on the service’s HTTPS URL.
3. In [Vercel](https://vercel.com/new), import the repo into a Hobby project.
   Select **Next.js**, set **Root Directory** to `apps/web`, allow files
   outside that root so the workspace lockfile is available, and select
   Node.js 22. Use the default install and build commands. Set
   `NEXT_PUBLIC_DEMO_MODE=true` and `NEXT_PUBLIC_API_URL` to the Render HTTPS
   origin without a trailing slash or `/api`. Set the branch containing the
   demo changes as the Production Branch, deploy, and use the stable project
   domain shown under **Settings → Domains**. Confirm that production is
   publicly accessible in a signed-out browser.

The free API may take about a minute to wake after 15 minutes of inactivity.
The dashboard offers a retry if a request fails during wake-up. See
[Render Free limits](https://render.com/docs/free) and
[Neon Free limits](https://neon.com/pricing).

For local verification, create an empty local `invoice_demo` PostgreSQL
database. Set `DATABASE_URL` to its connection string and `DEMO_MODE=true`,
then run `npm ci`, `npm run build -w api`, and
`npm run start:demo -w api` from the repository root. In a second terminal,
set `NEXT_PUBLIC_DEMO_MODE=true` and `NEXT_PUBLIC_API_URL=http://localhost:3001`,
then run `npm run build -w web` followed by `npm run start -w web`.

---


## Prerequisites
- Vercel account (free): https://vercel.com
- Render account (free): https://render.com
- PostgreSQL database (use Vercel Postgres or Neon)

---

## Part 1: Deploy Database (PostgreSQL)

### Option A: Vercel Postgres (Recommended)
1. Go to your Vercel Dashboard
2. Create a new Postgres database
3. Copy the `DATABASE_URL` connection string

### Option B: Neon (Alternative)
1. Go to https://neon.tech
2. Create free PostgreSQL database
3. Copy the connection string

---

## Part 2: Deploy Backend API (Vercel)

### Step 1: Prepare Repository
```bash
cd d:\AdobeDC\project
git init
git add .
git commit -m "Initial commit"
```

### Step 2: Push to GitHub
1. Create a new repository on GitHub
2. Push your code:
```bash
git remote add origin https://github.com/YOUR_USERNAME/analytics-dashboard.git
git branch -M main
git push -u origin main
```

### Step 3: Deploy Backend on Vercel
1. Go to https://vercel.com/new
2. Import your GitHub repository
3. Configure:
   - **Framework Preset**: Other
   - **Root Directory**: `apps/api`
   - **Build Command**: `npm run vercel-build`
   - **Output Directory**: `dist`
   - **Install Command**: `npm install`

4. Add Environment Variables:
   - `DATABASE_URL`: Your PostgreSQL connection string
   - `NODE_ENV`: `production`
   - `PORT`: `3001`

5. Click **Deploy**
6. Copy the deployment URL (e.g., `https://your-api.vercel.app`)

---

## Part 3: Deploy Frontend (Vercel)

### Step 1: Deploy Frontend on Vercel
1. Go to https://vercel.com/new
2. Import the same GitHub repository
3. Configure:
   - **Framework Preset**: Next.js
   - **Root Directory**: `apps/web`
   - **Build Command**: `npm run build`
   - **Output Directory**: `.next`

4. Add Environment Variables:
   - `NEXT_PUBLIC_API_URL`: Your backend API URL from Part 2

5. Click **Deploy**
6. Your frontend will be live at `https://your-app.vercel.app`

---

## Part 4: Deploy Vanna AI Service (Render)

### Step 1: Create Web Service on Render
1. Go to https://render.com/dashboard
2. Click **New +** → **Web Service**
3. Connect your GitHub repository
4. Configure:
   - **Name**: `vanna-ai-service`
   - **Root Directory**: `services/vanna`
   - **Environment**: `Python 3`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `uvicorn main:app --host 0.0.0.0 --port $PORT`

### Step 2: Add Environment Variables
1. In Render dashboard, go to **Environment** tab
2. Add variables:
   - `DATABASE_URL`: Same PostgreSQL connection string
   - `GROQ_API_KEY`: Your Groq API key from https://console.groq.com
   - `PORT`: `8000`
   - `MODEL_NAME`: `llama-3.3-70b-versatile`

### Step 3: Deploy
1. Click **Create Web Service**
2. Wait for deployment to complete
3. Copy the service URL (e.g., `https://vanna-ai-service.onrender.com`)

---

## Part 5: Connect Services

### Update Frontend to Use Vanna AI
1. Go to Vercel Dashboard → Your Frontend Project
2. Add environment variable:
   - `NEXT_PUBLIC_VANNA_URL`: Your Render service URL
3. Redeploy frontend

### Update Backend API URL in Frontend
Edit `apps/web/src/lib/api.ts`:
```typescript
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
const VANNA_URL = process.env.NEXT_PUBLIC_VANNA_URL || 'http://localhost:8000';
```

Commit and push changes - Vercel will auto-deploy.

---

## Part 6: Initialize Database

### Run Database Migration
1. Install Vercel CLI:
```bash
npm i -g vercel
```

2. Link to your API project:
```bash
cd apps/api
vercel link
```

3. Run Prisma commands:
```bash
vercel env pull .env.production
npx prisma db push --schema=./prisma/schema.prisma
```

---

## Verification

### Test Endpoints
1. **Frontend**: Visit your Vercel frontend URL
2. **Backend API**: Test `https://your-api.vercel.app/api/stats`
3. **Vanna AI**: Test `https://vanna-ai-service.onrender.com/health`

### Check Chat with Data
1. Open your deployed frontend
2. Click "Chat with Data"
3. Ask: "What's the total spend?"
4. Should see SQL + results

---

## Troubleshooting

### Frontend Build Fails
- Check environment variables are set
- Verify `NEXT_PUBLIC_API_URL` is correct

### Backend API Errors
- Check `DATABASE_URL` is correct
- Verify Prisma schema is pushed
- Check logs in Vercel dashboard

### Vanna AI 500 Errors
- Verify `GROQ_API_KEY` is set
- Check `DATABASE_URL` format
- View logs in Render dashboard

### CORS Issues
Backend already has CORS enabled. If issues persist, add your frontend domain to allowed origins in `apps/api/src/index.ts`.

---

## Costs

All services can run on **FREE TIERS**:
- ✅ Vercel: Free (hobby plan)
- ✅ Render: Free (limited hours, enough for demos)
- ✅ Neon/Vercel Postgres: Free tier available
- ✅ Groq API: Free tier with generous limits

---

## Next Steps

1. Set up custom domain (optional)
2. Enable analytics in Vercel
3. Set up monitoring/logging
4. Configure CI/CD pipelines

Your full-stack analytics dashboard is now live! 🚀
