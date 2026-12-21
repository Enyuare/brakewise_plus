# CLAUDE.md

Repo-wide rules for every app and package in this monorepo. App-specific
guides (e.g. `apps/mobile-inspection/CLAUDE.md`) add to these.

## Code Style

### React / JSX
- Conditional rendering uses a ternary that returns `null`, never `&&`:
  ```tsx
  // Yes
  {isLoading ? <Spinner /> : null}
  {error ? (
    <p className="error">{error}</p>
  ) : null}

  // No
  {isLoading && <Spinner />}
  ```
  `&&` renders its left side when it is falsy, so a `0`, `NaN` or `""` shows
  up on the page (and in React Native, a bare string outside `<Text>` crashes).
  The ternary makes the "nothing" branch explicit.
