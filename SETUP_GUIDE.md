# Free-Tier Deployment Guide: Supabase + Netlify ($0/month)

This guide walks you through hosting **إدارة التموين الغذائي** completely on the **Supabase Free Tier** and **Netlify Free Tier** with zero credit card or paid upgrades.

---

## Part 1: Configure Supabase (Free Tier)

1. Go to [https://supabase.com](https://supabase.com), sign in, and click **New project**.
2. Choose a project name, set a strong database password, pick the region closest to your users, and select the **Free** plan.
3. Wait ~1 minute for the database to provision.
4. Open **SQL Editor** → **New query**, copy the entire contents of [`supabase/schema.sql`](./supabase/schema.sql), paste it in, and click **Run**.
   - This creates the `profiles`, `items`, and `transactions` tables, Row Level Security (RLS) policies, tamper-protection triggers, and atomic PostgreSQL RPC functions (`record_transaction`, `reverse_transaction`, `get_period_report`, `seed_default_items`).
5. **Lock down public sign-ups (Recommended for security):**
   - Go to **Authentication** → **Providers** → **Email** (or **Sign In / Providers**).
   - Disable **Allow new users to sign up** if only your team should access the app (so strangers cannot register accounts).
6. **Create your Admin account:**
   - Go to **Authentication** → **Users** → **Add user** → **Create new user**.
   - Enter your email & a strong password, check **Auto Confirm User**, and click **Create user**.
   - The **very first user** created automatically receives the `admin` role!
   - Any additional users you add later default to `assistant` (you can promote/demote or deactivate them anytime inside the app's **الإعدادات والإدارة** page).
7. **Copy your API credentials:**
   - Go to **Project Settings** → **API** (or **Data API** / **API Keys**).
   - Copy:
     - **Project URL** (`https://xxxxx.supabase.co`)
     - **anon / publishable public key** (safe for frontend because every table is protected by RLS — **NEVER** use the `service_role` / secret key in the frontend!).

---

## Part 2: Deploy Frontend to Netlify (Free Tier)

### Option A: Git-based auto-deploy (Recommended)
1. Push this folder to a private or public GitHub / GitLab repository.
2. Go to [https://app.netlify.com](https://app.netlify.com) → **Add new site** → **Import an existing project**.
3. Select your repository. Netlify automatically reads [`netlify.toml`](./netlify.toml):
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
4. Before or right after deploying, go to **Site configuration** → **Environment variables** → **Add a variable** and add:
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase anon/publishable key
5. Click **Deploys** → **Trigger deploy** → **Clear cache and deploy site**.

### Option B: Manual Drag-and-Drop (No Git needed)
1. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
2. Run `npm install && npm run build`.
3. Drag the generated `dist/` folder onto [https://app.netlify.com/drop](https://app.netlify.com/drop).

---

## Part 3: Final Supabase Auth URL Configuration (Important!)

1. Copy your live Netlify URL (e.g., `https://your-site-name.netlify.app`).
2. In Supabase, go to **Authentication** → **URL Configuration**:
   - Set **Site URL** to `https://your-site-name.netlify.app`.
   - Under **Redirect URLs**, add `https://your-site-name.netlify.app/**`.
   - This makes the **"نسيت كلمة المرور؟" (Forgot Password)** email link redirect safely back to your Netlify app.

---

## Free-Tier Tips (Staying 100% Free)
- **Supabase Free Tier pause note:** Free Supabase projects pause after 7 days of complete inactivity (zero API requests). Using the app at least once a week keeps it active automatically — and if it ever pauses, you can unpause it in 1 click from the Supabase dashboard with zero data loss.
- **Netlify Free Tier optimization:** Built-in `netlify.toml` caches `/assets/*` with `immutable` for 1 year, Vite splits `@supabase/supabase-js` into a separate cached chunk, and there are zero external font/CDN requests — keeping bandwidth tiny and load times instant.
