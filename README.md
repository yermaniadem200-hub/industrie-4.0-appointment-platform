# Medical Appointment Platform

A full-stack appointment-booking platform with separate patient and healthcare-professional workspaces. Patients can request appointments manually or through a conversational assistant; professionals manage availability and respond to requests.

## Author

**Adem Amin Armani**

AI and Robotics Master's student at ISET Bizerte, Tunisia.

> Screenshots below come from the project report and use demonstration data.

## Screenshots

| Sign in | Patient workspace |
| --- | --- |
| ![Sign-in screen](images/01-login.png) | ![Patient workspace with manual booking and assistant](images/02-patient-space.png) |

| Conversational assistant | Professional availability management |
| --- | --- |
| ![Assistant conversation in Arabic](images/chatbot.png) | ![Professional availability management](images/07-doctor-indisponibilites.png) |

The accompanying [project report](rapport%20adem%20yermani.pdf) describes the design and implementation.

## Features

- Patient and professional account flows with role-specific dashboards.
- Manual appointment requests using professional availability.
- Chat-based appointment requests in French and Arabic, with English support for common interactions.
- Server-side checks for open hours and conflicting appointments before creating a request.
- Professional controls for confirming, refusing, rescheduling, and blocking time.
- Appointment status notifications and conversation history.

## Technology

- **Frontend:** React, TypeScript, TanStack Start/Router, Vite, Tailwind CSS.
- **Backend:** FastAPI, SQLAlchemy, PostgreSQL.
- **Authentication and data:** Supabase.
- **Conversational assistant:** Google Gemini API.

## Requirements

- Node.js 22.12 or newer and npm.
- Python 3.10 or newer.
- A PostgreSQL database, Supabase project, and Gemini API key for the full application.

The JavaScript dependencies are locked in `package-lock.json`; the backend dependencies are pinned in [`backend/requirements.txt`](backend/requirements.txt).

## Local development

### 1. Configure environment variables

From the project root, copy the example files:

```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
```

Replace the placeholder values with your own credentials. Never commit `.env` files.

### 2. Prepare the database

Apply the SQL files in [`supabase/migrations/`](supabase/migrations/) to your Supabase PostgreSQL database in filename order.

To create demonstration accounts and sample professional data, configure the `SEED_*` values in `backend/.env`, then run:

```powershell
python backend\seed.py
```

Run the seed script only against a development or disposable Supabase project. It uses the service-role key and creates or updates the configured accounts.

### 3. Install dependencies

```powershell
npm ci
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
```

On macOS or Linux, activate the virtual environment with:

```sh
source .venv/bin/activate
```

### 4. Start the application

Run the API from the project root:

```powershell
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

In a second terminal, start the frontend:

```powershell
npm run dev
```

The Vite development server proxies `/api` requests to the FastAPI server on port `8000`.

## Environment variables

| File | Variables | Purpose |
| --- | --- | --- |
| `.env` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_USE_MOCK` | Frontend Supabase connection and optional mock mode. |
| `backend/.env` | `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `CORS_ORIGINS`, `GEMINI_API_KEY`, `GEMINI_MODEL` | API database, authentication, CORS, and assistant configuration. |
| `backend/.env` (seeding only) | `SUPABASE_SERVICE_ROLE_KEY`, `SEED_DOCTOR_EMAIL`, `SEED_DOCTOR_PASSWORD`, `SEED_CLIENT_EMAIL`, `SEED_CLIENT_PASSWORD` | Administrative access and credentials for the optional demo seed. |

The Supabase anon/publishable key is intended for browser use and must be protected by database policies. Keep the Supabase service-role key, database URL, and Gemini API key on the server only. Do not put them in variables with a `VITE_` prefix.

## Useful commands

```sh
npm run dev
npm test
npm run lint
npm run typecheck
npm run build
```

## Repository layout

```text
backend/             FastAPI application, database models, chatbot, and seed script
images/              Screenshots used in the report and this README
src/                 React application and routes
supabase/migrations/ PostgreSQL schema migrations
main.py              Root Uvicorn entry point for the backend
package.json         Frontend scripts and dependencies
LICENSE              MIT License
```

## Troubleshooting

### The API cannot connect to PostgreSQL

- Check that `DATABASE_URL` in `backend/.env` points to a reachable PostgreSQL database.
- Confirm that the database credentials are correct and that network access is allowed.

### Supabase authentication does not work

- Confirm that `SUPABASE_URL` and `SUPABASE_ANON_KEY` match your Supabase project.
- Apply the SQL migrations in filename order and check that the project's database policies are enabled.

### The conversational assistant does not respond

- Confirm that `GEMINI_API_KEY` is set in `backend/.env`.
- Check that `GEMINI_MODEL` names a model available to your API key.

## Deployment

The repository does not currently include a deployment configuration. Production deployment needs a hosted FastAPI API and database, configured frontend/backend environment variables, and a same-origin `/api` route or equivalent reverse proxy. Verify the deployment setup before advertising a live Vercel deployment.

## Acknowledgements

The project was started with Lovable, then developed further using Vercel and Cursor.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE).
