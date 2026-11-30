# VINAA

VINAA is an Anna University examination preparation platform. The repository starts with the supplied React design and adds the first backend and data foundations without treating sample content as verified academic data.

## Current implementation

- React 19, TypeScript, Vite, Tailwind CSS 4 frontend, retaining the supplied lavender design.
- Supabase Auth signup, password login, session restore/refresh, logout, recovery email, and password update flow. The browser uses only the Supabase project URL and public anon key.
- PostgreSQL migration for a multi-university academic catalog, syllabus versions, paper provenance, extracted questions, analysis verification, student progress, study plans, and audit data.
- Row Level Security for student-owned records; published academic data is readable, while catalog and paper administration requires an entry in `admin_users`.
- An admin workspace for catalog and syllabus entry, permitted PDF upload with actor/time confirmation, extracted-question review, optional AI similarity suggestions, and publish-after-verification.
- FastAPI health, exact-repeat normalization/counting, three deterministic planner modes, authenticated admin APIs, and text extraction with optional Tesseract OCR for scanned pages.
- Published verified questions load from Supabase in the student view; question progress, Top Revision filters, per-user planner tasks, and subject history use RLS-protected Supabase records.
- Dashboard counts are computed from verified published questions and the signed-in student's saved statuses.

The academic catalog has no verified seed data until an admin enters sourced records. There are no default/sample questions. Similar-question grouping uses an admin-triggered AI pass over verified questions in batches of 30 within each syllabus unit; suggestions stay private until an admin verifies them. Each batch uses provider quota, so run it after adding papers rather than whenever a student opens a subject. The planner creates deterministic schedules from verified questions and current progress, saving per-student tasks in Supabase. It flags a saved plan for refresh after progress or planner-input changes and offers a manual reschedule for overdue tasks; it does not silently rewrite a student's schedule or run a background scheduler. Signup academic details are stored in a student-owned profile row and can be updated from the dashboard. When a student selects a subject from the catalog during signup, the auth trigger records the linked degree, department, regulation, and semester IDs; manual profile entry remains available when catalog data is missing. Catalog-subject history and current completion/revision/difficult counts also sync per student. Exact repeats are calculated only after paper publication. The extractor accepts numbered questions from selectable text and can OCR scanned pages when Tesseract and its language data are installed; extracted questions remain pending administrator review and unit classifications are never invented. Admins can save extraction corrections while a question remains pending, verify a mapping, or reject the question before publication. Optional AI can suggest a unit/topic; suggestions remain unverified until an admin confirms them. Paper uploads are queued in Supabase and processed by a separate worker process, which can reclaim stale jobs after a worker restart.

Automatic priority is recomputed after paper publication for questions without an administrator override. It adds 0.25 for two exact appearances, 0.35 for three, or 0.40 for four or more; 0.20 for a verified syllabus-unit mapping; 0.15 when any appearance falls within the latest three exam years represented in the data; and 0.10 for 8–12 marks or 0.20 for 13+ marks. Scores of at least 0.55 are High, at least 0.30 are Medium, and lower scores are Low. The student UI shows the contributing evidence. This is a revision ordering heuristic, not an exam prediction.

## Run locally

### Frontend

```powershell
Copy-Item .env.example .env.local
# Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local
pnpm.cmd install
pnpm.cmd dev
```

If Supabase is not configured, authentication reports that it is unavailable and does not create a local pretend account. In the Supabase dashboard, enable email authentication and set the site URL / redirect allowlist for local and deployed frontend URLs.

### Database

Apply all SQL files in `supabase/migrations/` in filename order to a new Supabase project using the SQL editor or Supabase CLI. This creates an empty academic catalog: add only sourced, reviewed records. After creating and verifying your own account, grant it admin access from the SQL editor (replace the email):

If you already applied migration `202611280001_initial_schema.sql`, do not run it again. Apply only the newer migration files that have not yet been applied, in filename order.

```sql
insert into public.admin_users (user_id)
select id from auth.users where email = 'your-admin-email@example.com'
on conflict do nothing;
```

Never expose a service-role key in the frontend.

### API

```powershell
Copy-Item backend/.env.example backend/.env
py -3.11 -m venv backend/.venv
& .\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
Set-Location backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

Set `VINAA_SUPABASE_URL`, `VINAA_SUPABASE_ANON_KEY`, and `VINAA_SUPABASE_SERVICE_ROLE_KEY` in `backend/.env`. The service-role key is server-only. Install the Tesseract OCR executable and English language data on the backend machine, and make sure `tesseract` is on `PATH`; `pip install -r requirements.txt` installs the Python OCR bridge and image library. Set `VINAA_OCR_LANGUAGE` to an installed Tesseract language code (default `eng`) and `VINAA_OCR_MAX_PAGES` to cap scanned pages per PDF (default 50). The API listens on `http://localhost:8000`; interactive docs are at `/docs`. Configure comma-separated `VINAA_FRONTEND_ORIGINS` before deployment. The migrations create the private `question-papers` Storage bucket. If Tesseract or its language data is unavailable, the analysis job fails with a specific status and the paper remains available for manual question entry.

Keep the API command running. In a second PowerShell window, start the persisted paper worker:

```powershell
Set-Location C:\path\to\Vinaa\backend
.\.venv\Scripts\python.exe -m app.worker
```

Run the API and worker as separate persistent services in production. The worker claims jobs from the database, downloads source files from the private Storage bucket, and retries interrupted jobs up to three times.

AI is disabled by default. To enable the Cloudflare adapter, set `VINAA_AI_ENABLED=true`, the account ID and API token in `backend/.env`; no key belongs in the frontend. The configured GPT-OSS 20B model has a Cloudflare free daily neuron allocation, then may require paid Workers usage; there is no unlimited free tier. The Groq adapter is disabled unless `VINAA_AI_ALLOW_BILLED_PROVIDERS=true`; its currently documented GPT-OSS 20B token rates are paid. Check the provider dashboards and terms before enabling. OpenRouter is not wired in this milestone. See [Cloudflare pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [Cloudflare model data handling](https://developers.cloudflare.com/workers-ai/platform/data-usage/), [Groq pricing and models](https://console.groq.com/docs/models), and [Groq data handling](https://console.groq.com/docs/your-data).

## API endpoints

- `GET /api/health`
- `POST /api/analysis/exact-repetitions`
- `POST /api/plans/draft`
- `POST /api/admin/papers` (admin session required; PDF upload)
- `GET /api/admin/papers` (admin session required)
- `PATCH /api/admin/questions/{question_id}` (admin session required)
- `POST /api/admin/questions/{question_id}/analyze` (admin session required; AI suggestion remains unverified)
- `POST /api/admin/subjects/{subject_id}/similarity-analysis` (admin session and AI provider required; creates review-only suggestions)
- `GET /api/admin/subjects/{subject_id}/similar-groups` and `PATCH /api/admin/similar-groups/{group_id}` (admin review)
- `POST /api/admin/papers/{paper_id}/publish` (admin session required; every extracted question must be reviewed as verified or rejected, and at least one must be verified)

The saved planner uses the `save_study_plan` database function to replace plan metadata and tasks atomically under the signed-in student's RLS identity. Admin APIs validate the Supabase access token and check the `admin_users` table. Paper permission confirmation records the admin user and timestamp and is required before publication. Paper-processing jobs are persisted and run by a separate worker; worker deployment and monitoring still need production configuration. Rescheduling after missed sessions is user-triggered; automatic monitoring, expanded analytics, and full functional/security/AI-accuracy validation remain to be built.
