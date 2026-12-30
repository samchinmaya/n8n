# n8n clone

A workflow automation tool inspired by [n8n](https://n8n.io), built from scratch in **TypeScript**.

You connect **nodes** (boxes) with **edges** (arrows) on a canvas. A **trigger** starts the workflow, and each node does one job and passes its output to the next one.

```
⏰ Every 9:00 AM  ──►  🌐 Get weather  ──►  📨 Send to Telegram
```

> 🚧 **V2 migration in progress.** The [v0.1.0 release](https://github.com/samchinmaya/n8n/releases/tag/v0.1.0) contains the edge-based backend. On `main`, the runner and tests are moving to [node links](#v2-runner-tests). The API and database still use the earlier edge format.
>
> Not affiliated with n8n GmbH.

---

## ✨ Planned features

- 🧩 **Visual editor:** drag nodes and connect them on a canvas (React Flow)
- ⚡ **Triggers:** manual run, webhook URL, cron schedule
- 🌐 **Nodes:** HTTP Request, Set, If, Telegram, Email, and more
- 📜 **Execution history:** status, per-node output and errors for every run
- 🔐 **Credentials:** API keys stored encrypted
- 👤 **Auth:** email/password login (better-auth)
- 📘 **API docs:** Swagger / OpenAPI page

---

## 🛠 Tech stack

| Layer | Tech |
|---|---|
| Runtime | [Bun](https://bun.com) |
| Language | TypeScript |
| API | [Elysia](https://elysiajs.com) |
| Database | PostgreSQL ([Neon](https://neon.tech)) |
| ORM / migrations | [Drizzle ORM](https://orm.drizzle.team) + drizzle-kit |
| Validation | [ArkType](https://arktype.io) |
| Auth | [better-auth](https://www.better-auth.com) |
| Frontend (planned) | React + [React Flow](https://reactflow.dev) |
| Deployment (planned) | Docker Compose on AWS EC2, Caddy, GitHub Actions |

---

## 🗄 Database schema

```mermaid
erDiagram
    users ||--o{ workflows : owns
    users ||--o{ credentials : owns
    users ||--o{ sessions : "logged in as"
    users ||--o{ accounts : "signs in with"
    workflows ||--o{ executions : "runs as"

    users {
        text id PK
        text name
        text email UK
        boolean email_verified
        text image
        timestamp created_at
        timestamp updated_at
    }
    workflows {
        uuid id PK
        text user_id FK
        text name
        boolean active
        jsonb nodes
        jsonb edges
        timestamp created_at
        timestamp updated_at
    }
    credentials {
        uuid id PK
        text user_id FK
        text name
        text type
        text data "encrypted"
        timestamp created_at
        timestamp updated_at
    }
    executions {
        uuid id PK
        uuid workflow_id FK
        execution_status status
        trigger_mode mode
        jsonb data "output per node"
        text error
        timestamp created_at
        timestamp finished_at
    }
    sessions {
        text id PK
        text user_id FK
        text token UK
        timestamp expires_at
        text ip_address
        text user_agent
    }
    accounts {
        text id PK
        text user_id FK
        text account_id
        text provider_id
        text password "hashed"
    }
    verifications {
        text id PK
        text identifier
        text value
        timestamp expires_at
    }
```

| Table | What it stores |
|---|---|
| `users` | people who log in (shape compatible with better-auth) |
| `workflows` | one automation: name, on/off switch, and the canvas (`nodes` + `edges` as JSON) |
| `credentials` | saved API keys for nodes, encrypted |
| `executions` | one row per run: what started it, its status, each node's output, and any error |
| `sessions` | one row per logged-in browser/device; its `token` is the login cookie (better-auth) |
| `accounts` | how a user signs in; for email/password this holds the hashed password (better-auth) |
| `verifications` | short-lived codes such as email verification or password reset (better-auth) |

**Enums**
- `execution_status`: `pending` → `running` → `completed` / `failed`
- `trigger_mode`: `manual` | `webhook` | `cron`

Deleting a user cascades to their workflows, credentials, sessions and accounts, and deleting a workflow cascades to its executions.

### V1 workflow JSON

```json
{
  "nodes": [
    { "id": "1", "type": "manualTrigger", "name": "Start",
      "position": { "x": 100, "y": 200 }, "params": {} },
    { "id": "2", "type": "httpRequest", "name": "Get weather",
      "position": { "x": 350, "y": 200 },
      "params": { "url": "https://api.example.com/weather", "method": "GET" } }
  ],
  "edges": [
    { "id": "e1", "source": "1", "target": "2" }
  ]
}
```

V1 stores connections in `edges`. The [shared V2 schema](packages/types/src/workflow.ts) now requires a `next` map on each node. [`linkNodes.ts`](apps/server/src/engine/linkNodes.ts) derives each target's `prev` list from those maps.

### V2 runner tests

Run the [runner tests](apps/server/src/engine/runWorkFlow.test.ts) from the repository root after installing dependencies.

```bash
bun test apps/server/src/engine/runWorkFlow.test.ts
```

The test helper takes `node(id, type, next, params)`. The third argument describes connections. The optional fourth argument configures the node. This example uses the helper inside a test to check that the trigger passes an order ID to Set.

```ts
const nodes = [
  node("1", "manualTrigger", { default: "2" }),
  node("2", "set", {}, { field: "status", value: "done" }),
];

const outputs = await runWorkFlow(nodes, { orderId: 42 });
expect(outputs["2"]).toMatchObject({ orderId: 42, status: "done" });
```

| Case | Node 1 `next` | Node 2 `next` | Expected behavior |
|---|---|---|---|
| Trigger → Set | `{ default: "2" }` | `{}` | Both nodes run once. |
| Stop at the trigger | `{}` | `{}` | Only node 1 runs, even with node 2 in the array. |
| Cycle | `{ default: "2" }` | `{ default: "1" }` | The runner detects the return to node 1 and throws. |

**Migration status.** The [traversal fix on `linked-nodes`](https://github.com/samchinmaya/n8n/commit/793131c25f851399a5dce0cb061b174bfb80e83b) advances the runner using `next.default`. On `main` at `fa2c89f`, the loop revisits the trigger immediately. This can make the cycle test pass even when the fixture has no return link.

---

## 📁 Project structure

This is a Turborepo monorepo with Bun workspaces.

```
n8n/
├── package.json              # workspaces + turbo scripts (dev, check-types, build)
├── turbo.json                # task pipeline
├── tsconfig.base.json        # shared TypeScript settings
├── apps/
│   └── server/               # the API (Elysia)
│       ├── package.json      # server deps + db:* scripts
│       ├── .env              # not committed
│       ├── src/
│       │   ├── db/
│       │   │   ├── index.ts          # Drizzle connection (Bun SQL → Postgres)
│       │   │   └── schema/           # one file per table
│       │   │       ├── user.ts
│       │   │       ├── workflow.ts
│       │   │       ├── credential.ts
│       │   │       ├── execution.ts
│       │   │       ├── session.ts     # better-auth tables
│       │   │       ├── account.ts
│       │   │       ├── verification.ts
│       │   │       └── index.ts      # re-exports all tables
│       │   ├── nodes/
│       │   │   ├── types.ts           # NodeContext + NodeDefinition (the shape every node follows)
│       │   │   ├── manualTrigger.ts   # starts a workflow by hand (/run) or from a webhook
│       │   │   ├── scheduleTrigger.ts # starts a workflow on a cron schedule
│       │   │   ├── httpRequest.ts     # calls a URL and returns the JSON response
│       │   │   ├── set.ts             # adds or replaces one field in the data
│       │   │   └── index.ts           # node registry: type name → node code
│       │   ├── engine/
│       │   │   ├── linkNodes.ts       # derives incoming links from each node's next map
│       │   │   ├── runWorkFlow.ts     # executes nodes and records outputs by ID
│       │   │   ├── runWorkFlow.test.ts # runner fixtures, input forwarding, and loop checks
│       │   │   ├── startExecution.ts  # creates an execution row, runs the workflow, saves completed/failed
│       │   │   ├── cronManager.ts     # starts/stops cron jobs for active workflows
│       │   │   └── validateWorkflow.ts # checks a workflow before saving: known node types, one trigger, valid cron, valid edges
│       │   ├── routes/
│       │   │   ├── workflows.ts       # workflow CRUD, run, webhook, executions per workflow
│       │   │   └── executions.ts      # latest executions, one execution by id
│       │   ├── auth/
│       │   │   ├── index.ts           # better-auth config: Drizzle adapter, email/password
│       │   │   └── plugin.ts          # Elysia plugin: sends /api/auth/* to better-auth, adds the `auth: true` route option
│       │   ├── lib/
│       │   │   └── ApiError.ts        # consistent JSON error responses
│       │   ├── scripts/
│       │   │   └── sampleWorkflow.ts  # runs a sample workflow through the engine
│       │   └── index.ts               # Elysia server: global error handler, routes, Swagger, loads cron schedules
│       ├── drizzle/                  # generated SQL migrations
│       └── drizzle.config.ts
└── packages/
    └── types/                # @n8n/types: shared ArkType WorkflowNode schema
        └── src/workflow.ts
```

Planned: `apps/web/` (the React Flow editor), importing the same `@n8n/types`.

---

## 🚀 Getting started

### Prerequisites
- [Bun](https://bun.com) v1.3+
- A PostgreSQL database (for example a free [Neon](https://neon.tech) project)

### 1. Clone and install
```bash
git clone https://github.com/samchinmaya/n8n.git
cd n8n
bun install          # from the root: installs every workspace
```

### 2. Environment variables
Create `apps/server/.env` (Bun loads `.env` from the folder a command runs in, and Turborepo runs the server inside `apps/server`):
```env
DATABASE_URL=postgresql://user:password@host/dbname?sslmode=require
PORT=3000
BETTER_AUTH_SECRET=   # a long random string: openssl rand -base64 32
BETTER_AUTH_URL=http://localhost:3000
```
Bun loads `.env` automatically. Never commit `.env`.

### 3. Create the database tables
```bash
cd apps/server
bun run db:migrate
```

### 4. Browse the database (optional)
```bash
cd apps/server
bun run db:studio
```
Then open https://local.drizzle.studio. Safari and Brave block it by default, so use Chrome/Firefox or turn off Brave Shields for that site.

---

## 📜 Scripts

| Command | Run in | What it does |
|---|---|---|
| `bun run dev` | root | start every app with auto-reload (server: http://localhost:3000) |
| `bun run check-types` | root | type-check every workspace |
| `bun run db:generate` | `apps/server` | create a SQL migration from schema changes |
| `bun run db:migrate` | `apps/server` | apply migrations to the database |
| `bun run db:studio` | `apps/server` | open Drizzle Studio to browse tables |
| `bun run src/scripts/sampleWorkflow.ts` | `apps/server` | run the sample workflow through the engine and print each node's output |

---

## 🔌 API

Interactive docs (Swagger): **http://localhost:3000/openapi**

🔒 = needs a logged-in user (session cookie); otherwise it returns `401`.

| Method | Route | What it does |
|---|---|---|
| `GET` | `/health` | health check |
| `POST` | `/api/auth/sign-up/email` | create an account (`name`, `email`, `password`) |
| `POST` | `/api/auth/sign-in/email` | log in; sets the session cookie |
| `GET` | `/api/auth/get-session` | who is logged in (from the cookie) |
| `POST` | `/api/auth/sign-out` | log out |
| `GET` | `/workflows` | 🔒 list your workflows |
| `POST` | `/workflows` | 🔒 create a workflow |
| `GET` | `/workflows/:id` | 🔒 get one of your workflows |
| `PATCH` | `/workflows/:id` | 🔒 update a workflow (setting `active` starts/stops its cron schedule) |
| `DELETE` | `/workflows/:id` | 🔒 delete a workflow |
| `POST` | `/workflows/:id/run` | 🔒 run a workflow now and return the execution |
| `POST` | `/workflows/:id/webhook` | public: run an active workflow; the request body becomes the trigger's input |
| `GET` | `/workflows/:id/executions` | 🔒 a workflow's runs, newest first |
| `GET` | `/executions` | 🔒 your latest 20 runs |
| `GET` | `/executions/:id` | 🔒 one of your runs: status, each node's output, error |

### Auth
- Sign up and log in through `/api/auth/*` (better-auth). Logging in sets a session cookie; send it with every request.
- Each user only sees their own workflows and executions. Another user's workflow or run returns `404`, so it doesn't reveal that it exists.
- Executions have no `user_id`; they are filtered by joining to their workflow's owner.
- The webhook is public on purpose, so outside apps can call it. Only `active` workflows run.

Try it with curl:
```bash
curl -c cookies.txt -X POST http://localhost:3000/api/auth/sign-up/email \
  -H "Content-Type: application/json" \
  -d '{"name":"Sam","email":"sam@test.com","password":"password123"}'
curl -b cookies.txt http://localhost:3000/workflows
```

Every run is saved in `executions` with its trigger mode (`manual`, `webhook`, `cron`), status, per-node output and error.

### Errors
Every error comes back as JSON in the same shape:
```json
{ "message": "Workflow not found", "statusCode": 404, "success": false }
```

| Status | When |
|---|---|
| `400` | the request body or params are invalid (for example, an id that isn't a UUID) |
| `401` | the route needs a login and there's no valid session cookie |
| `403` | the webhook was called on a workflow that isn't `active` |
| `404` | the workflow or execution doesn't exist (or belongs to another user), or the route doesn't exist |
| `500` | something broke on the server; the details are only logged, never sent to the client |

### Cron schedules
Start a workflow with a `scheduleTrigger` node whose `params.cron` is a cron expression, then set the workflow to `active: true`:
```json
{ "id": "1", "type": "scheduleTrigger", "name": "Every minute", "position": { "x": 0, "y": 0 }, "params": { "cron": "*/1 * * * *" } }
```
Active schedules are reloaded when the server starts.

---

## 🗺 Roadmap

- [x] **Day 1: Database.** Schema, ArkType types, first migration
- [x] **Day 2: Nodes + engine.** Node interface, first nodes (Manual Trigger, HTTP Request, Set), node registry, the workflow runner
- [x] **Day 3: API.** Elysia routes for workflows and executions, Swagger docs, consistent API responses and errors
- [x] **Day 4: Triggers.** Webhook and cron triggers
- [x] **Day 5: Auth.** better-auth, per-user data
  - [x] better-auth tables, email/password sign-up and login, sessions, Elysia auth plugin
  - [x] workflow and execution routes protected per user
  - [ ] encrypted credentials (moved to v2)
- [x] **Backend hardening** (released as [v0.1.0](https://github.com/samchinmaya/n8n/releases/tag/v0.1.0))
  - [x] global error handler: one JSON error shape, internal errors hidden
  - [x] better-auth only handles `/api/auth/*`, so unknown routes return a JSON 404
  - [x] validate workflows on create (node types, one trigger, cron, edges)
  - [x] loop guard: a workflow whose edges form a circle ends as `failed` instead of running forever
  - [x] derive the `TriggerMode` type in `startExecution.ts` from the `trigger_mode` pgEnum
  - [x] validate workflows on edit (PATCH), merged with the saved nodes and edges
  - [x] pass the webhook body through the trigger node to the next node
  - [x] mark runs left `running` after a server restart as `failed`
  - [x] type cleanup (`WorkflowRow` from the table type, remove `as any`)
  - [x] Turborepo monorepo (`apps/server`, `packages/types`) and unit tests for the engine and validator
- [ ] **Day 6: Frontend part 1.** React Flow editor, workflow list, save and load
- [ ] **Day 7: Frontend part 2.** Node settings, run button, executions page, If node
- [ ] **Day 8: Deploy.** Docker, AWS EC2, Caddy (HTTPS), GitHub Actions CI/CD


### Known limitations

- Workflows are a straight chain: no branching or If node yet
- No stored credentials: API keys go in node params
- No frontend yet: use the API (Swagger docs at `/openapi`)
- Not hardened for public deployment (no SSRF guard on the HTTP node, no webhook rate limit)

---

## 🙏 Inspiration

- [n8n](https://github.com/n8n-io/n8n): the original open-source workflow automation tool
