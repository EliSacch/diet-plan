# Frontend

The frontend is built with React + Typescript

## Table of content

- [Accessibility](#accessibility)

- [Languages](#languages)

- [Deployment](#deployment)
  - [Local Deployment](#local-deployment)

- [Testing](#testing)
  - [Unit Tests](#unit-tests)
  - [Coverage](#coverage)

- [Linting and Formatting](#linting-and-formatting)
  - [Linting](#linting)
  - [Skipping a rule](#skipping-a-rule)
  - [Oxlint Configuration](#oxlint-configuration)
  - [Formatting](#formatting)

- [Data Fetching](#data-fetching)

- [Technologies](#technologies)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Accessibility

Requirements are in [ACCESSIBILITY.md](ACCESSIBILITY.md). `yarn lint` enforces the jsx-a11y rules and fails CI as `frontend lint` on every pull request.

The day strip on the home page shows up to 15 days either side of the selected day, and starts no earlier than the Monday of the previous week. A `?date=` before that Monday opens today. The limit is only in the frontend: the API still accepts older dates. Only the selected day is a Tab stop. Tab moves to that day, and the next Tab leaves the strip.

Inside the strip, Left and Right move focus to the previous and next available day, skipping days the plan does not cover. Home and End move to the first and last available day. Enter or Space selects the focused day. Moving focus does not change the selected day.

## Languages

English in `src/i18n/locales/en.ts` is the source catalog. `MessageCatalog` is derived from its `errors` keys, so every other language file must use the same keys. Italian in `src/i18n/locales/it.ts` is checked with `satisfies MessageCatalog`.

`src/i18n/index.ts` registers the catalogs. On load, the app walks `navigator.languages`, keeps the language part (`it` from `it-IT`), and uses the first catalog that exists. Anything else falls back to `en`. `messageForProblem` returns the catalog string for a known problem `code`. `UNKNOWN` is the fallback when the code is missing. An unknown code uses the response `detail` when there is one.

To add a language, add a file such as `src/i18n/locales/fr.ts` with the same `errors` keys, import it in `src/i18n/index.ts`, and add it to `catalogs` under its language code (`fr`).

## Deployment

### Local deployment

From the frontend directory

```bash
cd frontend
```

Install (if not already installed) and use the compatible node version

```bash
nvm install
nvm use
```

Install the Node dependencies with yarn:

```bash
yarn install
```

Then start the app:

```bash
yarn start
```

The Vite dev server proxies `/api` and `/auth` to `http://localhost:8000`. The FastAPI server has to be running on port 8000. `yarn start` only serves the UI.

## Testing

### Unit tests

Run unit tests with

```bash
yarn test
```

### Coverage

[@vitest/coverage-v8](https://vitest.dev/guide/coverage) reports how much of the source the tests exercise. It is a dev dependency, installed with `yarn install`.

```bash
yarn vitest run --coverage
```

`vitest run` runs the suite once and exits. The report prints a summary and writes an HTML report under `coverage/`.

## Linting and Formatting

### Linting

[Oxlint](https://oxc.rs/docs/guide/usage/linter) checks the code. It is a dev dependency, installed with `yarn install`.

```bash
yarn lint
```

`yarn lint` also runs the accessibility rules from [ACCESSIBILITY.md](ACCESSIBILITY.md). A violation fails the command. `yarn lint --fix` applies the fixes Oxlint can make automatically.

### Skipping a rule

Name the rule in an Oxlint comment. The rest of the file still lints. Put the reason after `--`.

Skip the next line:

```tsx
// oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- Escape and Close cover the keyboard
<div onClick={onBackdropClick} />
```

Inside JSX, use a JSX comment: `{/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- reason */}`. `oxlint-disable-line` skips the line the comment sits on.

Skip a block, then turn the rule back on:

```tsx
/* oxlint-disable jsx-a11y/click-events-have-key-events -- Escape and Close cover the keyboard */
<div onClick={onBackdropClick}>...</div>
/* oxlint-enable jsx-a11y/click-events-have-key-events */
```

A comment at the top of the file, with no `oxlint-enable`, skips that rule for the whole file. A bare `oxlint-disable` turns every rule off for that span.

### Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

### Formatting

[Oxfmt](https://oxc.rs/docs/guide/usage/formatter) formats the code. It is a dev dependency, installed with `yarn install`.

```bash
yarn format
```

`yarn format --check` reports files that are not formatted and does not change them.

[Back to the top](#frontend)

## Data Fetching

[Axios](https://axios-http.com/) sends HTTP. [TanStack Query](https://tanstack.com/query/latest) decides when a request runs and keeps the cache, loading state, and errors.

`src/api/client.ts` creates one Axios instance with `withCredentials: true`, so the browser sends the session cookie. Functions in `src/api` call that instance. Reads use `useQuery` and pass its `AbortSignal` into Axios, so the request cancels when the query is dropped. Writes use `useMutation`. `App` holds one `QueryClient` inside `QueryClientProvider`. An Axios error whose body is a problem is mapped to a catalog message with `messageForProblem`.

The options of every date and every weekday are cached under `planOptionsQueryKey`. Saving a weekly choice, changing a custom option, or uploading a diet refreshes all of them, because each can change several days.

`EditablePlanSlots` shows the categories of a date on Home and of a weekday on Weekly plan, and saves one category at a time. A save on Home changes that date only. A save on Weekly plan sends the browser's date as `valid_from`, and changes that weekday from then on.

After a new diet, `needs_review` marks a choice that the diet no longer offers. Saving it, even unchanged, clears the mark. `InactiveChoices` lists the weekly choices whose category the diet dropped. Its Remove button saves an empty list for that weekday.

The session query is the exception. A `401` means there is no session, so that query returns `null` and the status is signed out. Other failed requests surface as an error.

[Back to the top](#frontend)

## Technologies

- React and TypeScript
- Vite
- Axios and TanStack Query
- Vitest, Testing Library, and jsdom
- Oxlint and Oxfmt
- Yarn
