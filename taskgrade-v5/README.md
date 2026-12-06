# TaskGrade – Corporate Task Assignment & Grading System

A web application where managers assign work to employees, track progress and grade completed
tasks against clear criteria – with a built-in collaborative real-time code editor for
software-development tasks.

**Current version: V4 – Collaborative Real-Time Code Editor.** See [docs/VERSIONS.md](docs/VERSIONS.md).

## Quick start

```bash
cp .env.example .env            # then edit the secrets
docker compose up -d            # PostgreSQL + Redis
npm install
npm run db:generate
npm run db:migrate -- --name init
npm run db:seed
npm run dev                     # API :4000, collab :4001, web :5173
```

Open http://localhost:5173 and sign in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`.
