# VINAA

VINAA is an Anna University examination preparation platform. The repository starts with the supplied React design and adds the first backend and data foundations without treating sample content as verified academic data.

## Current implementation

- React 19, TypeScript, Vite, Tailwind CSS 4 frontend, retaining the supplied lavender design.
- Supabase Auth signup, password login, session restore/refresh, logout, and password reset email requests. The browser uses only the Supabase project URL and public anon key.
- PostgreSQL migration for a multi-university academic catalog, syllabus versions, paper provenance, extracted questions, analysis verification, student progress, study plans, and audit data.
- Row Level Security for student-owned records; published academic data is readable, while catalog and paper administration requires an entry in `admin_users`.
- FastAPI health, exact-repeat normalization/counting, and deterministic draft planner endpoints.

The academic catalog has no verified seed data yet. The existing question list in the UI is explicitly labelled sample material and is not official or a prediction. Paper upload/OCR, AI analysis, academic admin screens, cloud question progress/history, and planner persistence are not implemented in this milestone.

## Run locally

### Frontend

```powershell
Copy-Item .env.example .env.local
# Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local
pnpm install
pnpm dev
```

If Supabase is not configured, authentication reports that it is unavailable and does not create a local pretend account. In the Supabase dashboard, enable email authentication and set the site URL / redirect allowlist for local and deployed frontend URLs.

### Database

Apply `supabase/migrations/202611280001_initial_schema.sql` to a new Supabase project using the Supabase CLI or SQL editor. The migration deliberately creates an empty academic catalog: add only sourced, reviewed records. Grant administrator access by inserting a trusted authenticated user UUID into `public.admin_users` from a privileged SQL session. Never expose a service-role key in the frontend.

### API

```powershell
Copy-Item backend/.env.example backend/.env
python -m venv backend/.venv
backend/.venv/Scripts/Activate.ps1
python -m pip install -r backend/requirements.txt
Set-Location backend
uvicorn app.main:app --reload
```

The API listens on `http://localhost:8000`; interactive docs are at `/docs`. Configure comma-separated `VINAA_FRONTEND_ORIGINS` before deployment. The analysis and planner endpoints are deterministic utilities and currently accept no private student data.

## API endpoints

- `GET /api/health`
- `POST /api/analysis/exact-repetitions`
- `POST /api/plans/draft`

The SQL schema and API are early foundations. Before production, add authenticated API verification, rate limits, background jobs, storage policies, operational monitoring, and security/accuracy review.
