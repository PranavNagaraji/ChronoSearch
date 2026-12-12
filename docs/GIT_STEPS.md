# Staging, committing and pushing

Run every command from the repository root (`ChronoSearch - Copy`) in PowerShell. Each step says what to expect, so stop and check if the output differs.

## 1. Check who will be recorded as the author

```powershell
git config user.name
```

```powershell
git config user.email
```

These should print your GitHub username and your GitHub noreply address (`…@users.noreply.github.com`). If not, set them for this repository:

```powershell
git config user.name "PranavNagaraji"
```

```powershell
git config user.email "<your-id>+PranavNagaraji@users.noreply.github.com"
```

The commits below use only `-m` messages with no trailer lines, so you are the only author and committer.

## 2. Check what will be committed

```powershell
git status --short
```

Expect modified and new files under `apps/`, `docs/`, `.github/` and `README.md`. Make sure none of these appear:

- `.env`, `.env.local` or any other file with keys
- `apps/api/uploads/`
- `.next/`, `.next-e2e/`, `node_modules/`, `test-results/`, `playwright-report/`

They are excluded by `.gitignore` or `.git/info/exclude`, along with local editor and tool settings. To confirm the secrets file is ignored:

```powershell
git check-ignore -v apps/api/.env
```

It should print the `.gitignore` rule that matches.

## 3. Commit in focused steps

These commits have already been made in this repository; the steps are kept as a reference for future work.

Small commits with clear messages make the history easy to read. Run each block in order; each `git add` names exactly the files for that commit. Warnings such as "LF will be replaced by CRLF" are Git's Windows line-ending notices and can be ignored.

**API: numbered citations**

```powershell
git add apps/api/src/generation/answerGenerator.ts apps/api/src/generation/citations.ts apps/api/src/generation/citations.test.ts apps/api/src/rag.ts
```

```powershell
git commit -m "feat(api): number answer citations and verify them" -m "Give each retrieved passage a ref number, ask the model to cite claims as [n], and return a citations list with the passage text, validity and whether the answer used it. Report any marker that matches no passage as unknownRefs."
```

**API: port and CORS settings**

```powershell
git add apps/api/src/server.ts
```

```powershell
git commit -m "feat(api): make the port configurable and accept several web origins" -m "PORT sets the listening port. WEB_ORIGIN accepts a comma-separated list of allowed origins."
```

**API: tests**

```powershell
git add apps/api/src/e2e apps/api/src/repositories/vectorRepository.ts apps/api/package.json apps/api/package-lock.json
```

```powershell
git commit -m "test(api): add a live end-to-end suite and run every offline unit suite" -m "The suite files a throwaway document through the running API, asks on both sides of each version change, checks citations, every upload error and the delete-and-reopen sequence in PostgreSQL and Qdrant, and always cleans up. The lockfile now resolves packages from the public npm registry."
```

**Web: the redesign**

```powershell
git add -A apps/web/app apps/web/components apps/web/lib
```

```powershell
git commit -m "feat(web): redesign the interface as a dated archive with citations" -m "Add an as-of timeline with version-change navigation, a library with validity bars, answers with numbered citation previews, an evidence panel with version history, and drawers for small screens. Replace the default palette with paper and ink design tokens, Fraunces and IBM Plex type, and hairline rules."
```

**Web: tests and tooling**

```powershell
git add apps/web/tests apps/web/playwright.config.ts apps/web/vitest.config.mts apps/web/package.json apps/web/package-lock.json apps/web/next.config.ts apps/web/eslint.config.mjs apps/web/.gitignore apps/web/tsconfig.json
```

```powershell
git commit -m "test(web): add unit, browser and accessibility tests" -m "Vitest covers timeline maths, citation parsing and answer parsing. Playwright drives the production build against a stateful mock API on desktop and phone sizes, and axe-core checks WCAG 2.2 AA in light and dark themes."
```

**Continuous integration**

```powershell
git add .github/workflows/ci.yml
```

```powershell
git commit -m "ci: run typecheck, lint, unit, build, browser and accessibility checks"
```

**Documentation**

```powershell
git add README.md apps/web/README.md docs
```

```powershell
git commit -m "docs: add results, screenshots, a study guide and git steps"
```

Nothing should be left:

```powershell
git status --short
```

## 4. Check the history before pushing

Authors and committers of all commits (expect only you):

```powershell
git log --format="%an <%ae> | %cn <%ce>" | Sort-Object -Unique
```

No trailer lines in any message (expect only blank lines):

```powershell
git log --format="%(trailers)"
```

Recent commits:

```powershell
git log --oneline -10
```

## 5. Push

```powershell
git fetch origin
```

```powershell
git status -sb
```

The first line will show your branch as both ahead of and behind `origin/main`. Your local history was rewritten before this push: an older commit message was reworded and a framework-generated notes file was removed from every commit, so every commit ID differs from GitHub's. A normal push is therefore refused, and the branch must be force-pushed once:

```powershell
git push --force-with-lease origin main
```

`--force-with-lease` overwrites GitHub's `main` only if it is still exactly what you last fetched. If anything else was pushed in the meantime, the push is refused instead of silently discarding that work. Never use plain `--force` here.

Later pushes need no force: use `git push`.

## 6. After pushing

1. Open the repository's **Commits** page and confirm the history and author.
2. Open the **Actions** tab: the **CI** workflow starts automatically and should finish green in a few minutes. The README badge shows its status.
3. The **Contributors** list on the repository page is computed from `main`; after a force push GitHub can take a while to refresh it.
4. GitHub may keep the replaced commit reachable by its direct URL for some time. If that matters, GitHub Support can remove cached views of unreachable commits.
5. Optional: add a description and topics on the repository page (for example `rag`, `temporal`, `nextjs`, `postgresql`, `qdrant`, `gemini`, `playwright`, `accessibility`), and tag a release:

```powershell
git tag -a v1.0.0 -m "ChronoSearch 1.0"
```

```powershell
git push origin v1.0.0
```

## Re-running the checks locally

```powershell
cd apps/api; npm run typecheck; npm run test:unit; cd ../..
```

```powershell
cd apps/web; npm run lint; npm test; npm run build; npm run typecheck; npm run test:e2e; cd ../..
```

With the API running (`npm run dev` in `apps/api`) and its services configured:

```powershell
cd apps/api; npm run test:e2e; npm run evaluate; cd ../..
```
