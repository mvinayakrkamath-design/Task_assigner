# TaskGrade – Seven Sub-Versions

The project is delivered in seven incremental sub-versions following the Agile
(iterative) methodology from the proposal. Each version is a working,
testable product and is tagged in git (`v1` … `v7`), so any stage can be
checked out with `git checkout v3`, for example.

| Version | Theme | Proposal module | Key outcome |
|---|---|---|---|
| **V1** | Foundation & Secure Authentication | 3a – User management & authentication | Hardened API skeleton, sessions, RBAC, user admin |
| **V2** | Teams, Tasks & Status Flow | 3b – Task creation & assignment, 3c status tracking | Managers assign work; everyone tracks it |
| **V3** | Submissions & Secure File Handling | 3c – Submission upload | Attachments and deliverables, safely stored |
| **V4** | Collaborative Real-Time Code Editor | Software-development feature | Multi-user live coding per task (CRDT) |
| **V5** | Rubric-Based Grading & Code Review | 3d – Rubric grading & feedback | Weighted scores, feedback, line comments |
| **V6** | Performance Analytics & Reports | 3e – Dashboard & reports | Charts, scores, Excel/PDF export |
| **V7** | Notifications, MFA & Production Hardening | 3f – Notifications & deadline alerts | Alerts, TOTP MFA, audit viewer, CI, deployment |

---

## V1 – Foundation & Secure Authentication

**Goal:** a secure base everything else builds on.

- npm-workspaces monorepo: `apps/api` (Fastify), `apps/web` (React + Vite), `packages/db` (Prisma schema + seed).
- Docker Compose for PostgreSQL 16 and Redis 7 (loopback-bound, password-protected).
- Validated environment config (fails fast; production refuses insecure cookie/origin settings).
- Authentication: Argon2id password hashing, server-side sessions in Redis (opaque 256-bit token,
  HttpOnly + Secure + SameSite=Strict `__Host-` cookie), idle and absolute timeouts, session rotation
  on login, revocation on password/role/status change.
- Brute-force protection: per-IP rate limit on login + per-account lockout (5 failures → 15 min), timing
  equalisation for unknown accounts, generic error messages.
- CSRF defence in depth: Origin check + per-session synchronizer token; JSON/multipart-only bodies.
- Security headers (Helmet: strict CSP, HSTS, no-referrer, COOP/CORP), `Cache-Control: no-store`.
- Global Redis-backed rate limiting; 1 MiB body limit; Zod validation on every input.
- Role-based access control (ADMIN, MANAGER, EMPLOYEE) as route preHandlers.
- Forced password change for temporary passwords; NIST-style password policy.
- Append-only audit log of security events.
- Web: login, change password, role-aware layout, admin user management (create, role, disable, reset).

**Acceptance:** admin signs in with the seed account, is forced to change the password, creates a manager
and employees; disabled users are signed out immediately.

## V2 – Teams, Tasks & Status Flow

- Teams with a manager and members (admin manages teams).
- Managers create tasks: title, description, priority, deadline, assignment to an employee **or** a team
  (team assignment snapshots the members as individual assignees).
- Managers may only assign to members of teams they manage (admins anywhere).
- Status state machine: `ASSIGNED → IN_PROGRESS → SUBMITTED → GRADED`, with `SUBMITTED → IN_PROGRESS`
  ("changes requested"); every transition is role-checked and audited.
- Task comments; filtered, paginated task lists; personal dashboard with counts and overdue tasks.
- Object-level authorization: a task that a user may not see returns 404 (no ID enumeration).
- Internal domain-event bus so later versions (notifications) can react without touching task code.

## V3 – Submissions & Secure File Handling

- Managers attach reference files to tasks; employees submit deliverables (files + notes).
- Streaming uploads with per-file (10 MB) and per-request (5 files) limits.
- Content verification: extension allow-list **and** magic-byte sniffing; text files checked for binary content.
- Files stored outside any web root under random names, SHA-256 checksum recorded.
- Downloads are authorised per request and served as `attachment` with `nosniff` and a sanitised file name.
- Submission history (resubmission after "changes requested" keeps prior versions).

## V4 – Collaborative Real-Time Code Editor

- Every task gets a code **workspace** with multiple files (create / rename / delete).
- Real-time co-editing using **Yjs CRDTs** over WebSockets (Hocuspocus server) and **CodeMirror 6**:
  conflict-free merging, offline edits that sync on reconnect, shared undo history per user.
- Live presence: coloured remote cursors and selections, list of who is in the file.
- Syntax highlighting for JavaScript/TypeScript, Python, Java, C/C++, SQL, HTML, CSS, JSON, Markdown.
- Security: WebSocket access needs a single-use, 60-second ticket issued by the authenticated API;
  Origin check; per-document authorisation re-checked against the database; read-only mode for
  managers/admins viewing submitted work; workspaces lock automatically on submission
  (live connections are dropped via Redis pub/sub and reconnect read-only); connection throttling;
  document size cap.
- Scales horizontally: Redis extension syncs documents across collab-server replicas.
- Named **snapshots** (immutable versions) of the workspace; a snapshot can be attached to a submission.

## V5 – Rubric-Based Grading & Code Review

- Managers define rubrics with weighted criteria (weights must total 100 %), e.g. Quality 40 %,
  Timeliness 30 %, Completeness 30 %.
- Grading screen: score each criterion, criterion comments, overall feedback; the weighted total
  (0–100) is computed server-side, never trusted from the client.
- "Request changes" sends a submitted task back to In Progress with feedback.
- Code review: line-level review comments on submitted code snapshots.
- Employees see grades, per-criterion breakdown and feedback.

## V6 – Performance Analytics & Reports

- Performance score = average weighted grade in a chosen period (per the proposal).
- On-time completion rate, workload (open tasks, weighted by priority), overdue counts.
- Dashboards: per-employee and per-team, with Chart.js charts (grade trend, status distribution, workload).
- Data scoping: employees see themselves, managers their teams, admins everyone.
- Export to **Excel** (ExcelJS) and **PDF** (PDFKit) for appraisals; exports are audited.

## V7 – Notifications, MFA & Production Hardening

- Notifications for new assignments, approaching deadlines (24 h), overdue tasks, submissions, grades,
  changes requested, new comments – in-app (live via Server-Sent Events) and by email (BullMQ job queue
  + Nodemailer, retried with back-off).
- Scheduled deadline scanner (repeatable job, idempotent per task).
- TOTP multi-factor authentication (RFC 6238); secrets encrypted at rest with AES-256-GCM; can be
  required for admins and managers.
- Admin audit-log viewer with filters.
- Unit tests (Vitest) for scoring, state machine, file validation and path rules.
- Production deployment: multi-stage non-root Docker images, nginx reverse proxy with TLS-ready config,
  strict CSP for the SPA, WebSocket proxying, GitHub Actions CI (typecheck, tests, `npm audit`, image scan).
