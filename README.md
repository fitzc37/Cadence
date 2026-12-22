# Cadence

Cadence is a personal planning application for organizing goals, tasks, habits, and focus sessions. It supports a local workspace and optional cloud synchronization through Supabase.

[Live application](https://cadence-planner-ke.netlify.app) · [Deployment notes](DEPLOYMENT.md)

![Cadence dashboard with sample workspace data](https://raw.githubusercontent.com/fitzc37/fitzc37/main/assets/projects/cadence-dashboard.jpg)

## Features

- Plan goals in time-based segments and track task completion.
- Prioritize tasks by due date and priority, with support for recurring tasks and subtasks.
- Review activity, habits, focus sessions, and progress in the dashboard.
- Use a local workspace or sign in for cloud synchronization.
- Install the progressive web app and apply available updates from the app.

## Architecture

```mermaid
flowchart LR
  UI[HTML and CSS interface] --> Views[JavaScript views]
  Views --> Planning[Planning and progress logic]
  Views --> State[Workspace state]
  Planning --> State
  State <--> Storage[Browser local storage]
  State <--> Sync[Supabase sync]
  Sync <--> Auth[Supabase Auth and database]
  Worker[Service worker] --> Shell[Cached application shell]
```

The application uses native JavaScript modules. Planning logic and state normalization live in separate modules so they can be tested with Node's built-in test runner. Cloud synchronization is optional, and deployment configuration is documented in [DEPLOYMENT.md](DEPLOYMENT.md).

## Run locally

Install a current Node.js LTS release, then run

```sh
npm start
```

Open `http://localhost:8080`. For your own cloud environment, configure a Supabase project and follow the deployment notes. Keep privileged service-role credentials on the server.

## Verify and build

```sh
npm test
npm run build
```

The test suite covers planning, date handling, state normalization, authentication flows, privacy defaults, and service worker updates. The build writes a static deployment to `dist/`.

## Project structure

| Path | Purpose |
| --- | --- |
| `js/` | Application modules, views, state, and synchronization |
| `css/` | Layout, components, and visual styles |
| `supabase/migrations/` | Database schema and security migrations |
| `tests/` | Node.js automated tests |
| `tools/` | Local server and static build scripts |
| `sw.js` | Application shell caching and update handling |

## Privacy and security

Activity collection and sharing default to off. Cloud access depends on the configured Supabase authentication and database policies. Review the migrations and deployment settings before operating a public instance.
