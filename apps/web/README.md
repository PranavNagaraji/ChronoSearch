# ChronoSearch web

The Next.js interface for ChronoSearch. See the [main README](../../README.md) for setup and the [study guide](../../docs/STUDY_GUIDE.md) for how it works.

```powershell
npm ci
npm run dev -- --port 3001   # needs the API on http://localhost:3000
```

| Script | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build`, `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript (run after a build, which generates `next-env.d.ts`) |
| `npm test` | Vitest unit tests in `tests/unit` |
| `npm run test:e2e` | Playwright browser and accessibility tests in `tests/e2e`, against a mock API |

`NEXT_PUBLIC_API_URL` (in `.env.local`, for example `http://localhost:3000`) sets the API address and is required.
