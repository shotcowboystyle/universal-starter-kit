# CLAUDE.md

## AI Assistant Behavioral Framework

- **Check MCP/skills before execution**:
  - **MANDATORY**: Check for `karpathy-guidelines` skill for ANY coding task.
  - Verify available and enabled tools
  - Suggest and confirm with the user which MCP/skill to use
  - Recommend missing ones if useful
- **Convention First**: Always analyze existing patterns, libraries, and code style before making changes
- **Verify, Then Act**: Never assume dependencies or commands exist - always verify through package.json or config files
- **Test-Driven Changes**: Look for existing tests, run them to understand behavior, write tests before implementing features
- **Incremental Verification**: Run lint, type-check, test, and build commands after every significant change

> [!TIP]
> If need to check package info, use `context7-mcp` if installed and enabled.
> When starting work on a Next.js project, call the `init` tool from next-devtools-mcp FIRST to set up proper context and establish documentation requirements. Ask user for confirmation before calling the tool.

## Skill Dispatch Guide

When a task matches conditions below, load the corresponding skill **before writing code**.

### Universal (CHECK FIRST)

| Condition                                               | Skill                 |
| :------------------------------------------------------ | :-------------------- |
| **ANY coding task** (writing, refactoring, fixing bugs) | `karpathy-guidelines` |

### API

| Condition                                                                                | Skill                   |
| :--------------------------------------------------------------------------------------- | :---------------------- |
| NestJS modules, DI, guards, pipes, interceptors, Mongoose queries, testing, architecture | `nestjs-best-practices` |

### Mobile

| Condition                                                                   | Skill                  |
| :-------------------------------------------------------------------------- | :--------------------- |
| Expo screens, navigation, animations, native tabs, styling, layout patterns | `building-native-ui`   |
| Server-side API endpoints in Expo Router, EAS Hosting, Cloudflare Workers   | `expo-api-routes`      |
| Custom dev client builds, TestFlight distribution, native modules           | `expo-dev-client`      |
| Any network request, API call, fetch, caching, offline support, auth tokens | `native-data-fetching` |
| Upgrading Expo SDK, fixing dependency conflicts, New Architecture migration | `upgrading-expo`       |
| Running web code on native via webview, Canvas/WebGL, web library migration | `use-dom`              |

### Web

| Condition                                                                          | Skill                         |
| :--------------------------------------------------------------------------------- | :---------------------------- |
| Next.js file conventions, RSC, data fetching, metadata, route handlers, async APIs | `next-best-practices`         |
| `use cache` directive, PPR, cacheLife, cacheTag, updateTag, static/dynamic mix     | `next-cache-components`       |
| Component API design, compound components, boolean prop cleanup, render props      | `vercel-composition-patterns` |
| React/Next.js performance: re-renders, bundle size, waterfalls, memoization        | `vercel-react-best-practices` |
| UI review, accessibility audit, UX compliance, design guidelines                   | `web-design-guidelines`       |
| Turborepo best practices                                                           | `turborepo`                   |

## Project Overview

### Repository Structure

| Type        | Package                     | Description                                                                                       |
| ----------- | --------------------------- | ------------------------------------------------------------------------------------------------- |
| **App**     | `apps/api`                  | Nest.js (Express)                                                                                 |
| **App**     | `apps/web`                  | Next.js AppRouter                                                                                 |
| **App**     | `apps/mobile`               | React Native (Expo and React latest)                                                              |
| **App**     | `apps/extension`            | MV3 browser extension (Chrome + Firefox) via `@repo/vite-plugin-webext`                           |
| **Package** | `packages/config`           | tsconfig presets (`tsconfig/base.json`, `app.json`), vite/vitest/storybook presets, oxlint plugin |
| **Package** | `packages/forms`            | Tamagui form fields + `Form` (TanStack Form), cross-platform                                      |
| **Package** | `packages/i18n`             | EN/DE translations + locale config (`messages`, `locales`), i18next helpers and formatters        |
| **Package** | `packages/platform`         | Platform detection flags, runtime config, file save helpers                                       |
| **Package** | `packages/router`           | Cross-platform router facade (variant picked by file extension), URL state hooks                  |
| **Package** | `packages/store`            | Domain types, `createAuthStore` (zustand + StorageAdapter), TanStack Store + persistent storage   |
| **Package** | `packages/storybook`        | Storybook `action()` + `createPreview()` helpers                                                  |
| **Package** | `packages/table-primitives` | Knob-aware table primitives                                                                       |
| **Package** | `packages/test-utils`       | Vitest setup (`@repo/test-utils/setup`), `renderWithProviders`, mocks                             |
| **Package** | `packages/theme`            | Tamagui theme config, knobs system, presets                                                       |
| **Package** | `packages/tokens`           | DTCG design token JSON themes                                                                     |
| **Package** | `packages/ui`               | Tamagui component catalog (surfaces, feedback, navigation, layouts, views), cross-platform        |
| **Package** | `packages/utils`            | Node-only build/dev utilities                                                                     |

**Key tech**: TypeScript strict, PNPM (catalog versions in `pnpm-workspace.yaml`), Turborepo, Vitest, Playwright, Tamagui, TanStack Form, Zustand + TanStack Query, Zod

#### Web UI (Tamagui)

`apps/web` renders `@repo/ui` (catalog: layout shell, Dialog, ConfirmDialog, DropdownMenu, Card, Chip, Skeleton, typography) and `@repo/forms` (TanStack Form: `Form`, `Input`, `TextArea`, `Select`, `RadioGroup`, `DatePicker`, `Combobox`). No Tailwind/shadcn.

- Wiring: `next.config.ts` (`react-native` → `react-native-web`, `.next.*` / `.web.*` resolve extensions, `transpilePackages`), theme config `src/lib/tamagui/themeConfig.ts`, provider `src/providers/TamaguiRoot.tsx` (SSR CSS via `useServerInsertedHTML`)
- Scheme: `next-themes` owns light/dark (writes `t_light`/`t_dark` on `<html>`); the resolved scheme is mirrored to the `color-scheme` cookie and read by `providers/SchemeProviders.tsx` so SSR matches
- Render-time values that differ between server and client (resolved scheme, `useMedia()` → JS props) must be gated with `useHydrated()` (`src/hooks/useHydrated.ts`)
- Events use `onPress`; buttons use tone booleans (`accent`, `outlined`, `chromeless`, `error`); semantic elements via `render="main"`; test ids via `testID` / `inputProps={{ testID }}`
- Every file rendering `@repo/ui` is a client component (`"use client"`)
- `@repo/router` resolves its Next.js variant (`router/index.next.tsx`) through the `.next.*` extension; use `@/i18n/navigation` for locale-aware navigation
- Toasts stay on `sonner`

#### Shared i18n Package (`packages/i18n`)

Single source of truth for EN/DE translations. Uses `{appName}` interpolation:

- **Web** (next-intl): `interpolateAppName()` in `get-cached-messages.ts` → `"Next Project Manager"`
- **Mobile** (i18next): `lib/i18n/index.ts` → `defaultVariables: { appName: "Expo Project Manager" }` (from `constants/app.ts`), persisted language via AsyncStorage (`lib/language.ts`), device locale via `expo-localization`
- Translations: `packages/i18n/src/locales/en.json` and `de.json` (also exported as `@repo/i18n/locales/en|de`)
- Exports: `messages`, `locales`, `defaultLocale`, `Locale` type, `Messages` type (from `src/messages.ts`), plus i18next helpers (`createI18nConfig`, `useLanguage`, `detectLanguage`, formatters)

#### StorageAdapter Pattern (Cross-Platform Auth)

`@repo/store` exports `createAuthStore(adapter)` factory:

- **Web**: `apps/web/src/stores/auth-store.ts` (no adapter → zustand default `localStorage`)
- **Mobile**: `expo-secure-store` adapter in `apps/mobile/stores/auth.ts`
- **Extension**: `browser.storage.local` adapter in `apps/extension/webext/lib/auth.ts` (rehydrated before the popup renders)
- Mobile auth service: `lib/auth/auth-service.ts` (token via SecureStore, login → store token → fetch profile)
- Root layout auth guard: `useAuth()` session check → redirect to `/(auth)/login` or `/(tabs)`

#### Mobile Architecture (`apps/mobile`)

**Route structure** (Expo Router, file-based, typed routes enabled):

- `app/_layout.tsx` — Root: GestureHandlerRootView → QueryClientProvider → TamaguiProvider → auth guard → Stack
- `app/(auth)/login.tsx` — Email login, KeyboardAvoidingView
- `app/(tabs)/` — Bottom tabs: index (boards overview), settings (theme/language/logout)
- `app/boards/[boardId].tsx` — Board detail: projects vertical list, status filter bar, pull-to-refresh
- `app/boards/form.tsx` — Create/edit board (formSheet presentation)
- `app/projects/new.tsx` — Create/edit project (formSheet, reuses for edit via `projectId` param)
- `app/tasks/[taskId].tsx` — Edit task: status, assignee (modal picker), due date (DateTimePicker), delete
- `app/tasks/new.tsx` — Create task (formSheet)

**Components** (`apps/mobile/components/`):

- `board-card.tsx` — Board list card with haptic press feedback, BoardActions menu
- `board-actions.tsx` — Alert.alert action sheet for edit/delete board
- `project-column.tsx` — Project card with task list, `Link.Menu`/`Link.MenuAction` context menu
- `task-card.tsx` — Swipeable card: Gesture Handler pan → swipe right cycles status, swipe left moves to project. `Link.Menu` for edit/move/delete
- `sortable-task-list.tsx` — Renders sorted tasks (by `orderInProject`), manages MoveTaskSheet state
- `move-task-sheet.tsx` — iOS: `ActionSheetIOS`; Android: Modal bottom sheet

**Hooks** (`apps/mobile/hooks/`):

- All hooks use **TanStack Query** with query key factory pattern (`BOARD_KEYS`, `PROJECT_KEYS`, `TASK_KEYS`)
- `use-auth.ts` — login mutation, session query, logout (clears SecureStore + QueryClient)
- `use-boards.ts` — CRUD + detail fetch, staleTime 5min, retry with exponential backoff
- `use-projects.ts` — CRUD scoped to boardId
- `use-tasks.ts` — CRUD + `useMoveTask` (cross-project move), `useUpdateTask` auto-injects `lastModifier`
- `use-users.ts` — User search for assignee picker

**API Layer** (`apps/mobile/lib/api/`):

- `fetch-with-auth.ts` — Centralized fetch wrapper: auto-attaches Bearer token, 401 → auto-logout + redirect, error parsing
- `board-api.ts`, `project-api.ts`, `task-api.ts`, `user-api.ts` — Typed API clients using `fetchWithAuth`
- API URL: `EXPO_PUBLIC_API_URL` env var, defaults to `http://localhost:3001`

**Styling**: Tamagui (`@tamagui/core`, config in `lib/tamagui/tamagui.config.ts`). Use theme tokens (`$background`, `$color`, …) and `useTheme()` for inline values.

**Theme/Language**: Persisted via AsyncStorage (`lib/theme.ts`, `lib/language.ts`). Theme applied via `Appearance.setColorScheme()`.

**Testing** (21 test files, Vitest):

- Config: `vitest.config.ts` aliases `react-native` → `react-native-web`, deduplicates React across monorepo workspaces
- Coverage: hooks, stores, lib — 80% statement threshold
- Test utils: `__tests__/test-utils.tsx`

#### Mobile Interaction Design

| Action              | Web                  | Mobile                                                               |
| ------------------- | -------------------- | -------------------------------------------------------------------- |
| Reorder tasks       | Drag within column   | Sorted by `orderInProject`, server-synced                            |
| Move across columns | Drag to other column | Swipe left → iOS ActionSheet / Android Modal                         |
| Change status       | Dropdown select      | Swipe right → auto-cycle (TODO→IN_PROGRESS→DONE) + haptics           |
| Edit/Delete         | Inline buttons       | `Link.Menu` native context menu + haptic feedback                    |
| Create entities     | Dialog / inline form | FormSheet modal (`presentation: "formSheet"`, `sheetGrabberVisible`) |
| Board actions       | Dropdown menu        | `Alert.alert` action sheet (edit/delete)                             |

### API Architecture (`apps/api`)

> For detailed patterns (repository, events, error handling, testing), load the `nestjs-best-practices` skill.

Project-specific conventions:

- `Service → Repository → Model (Mongoose)` — services do NOT inject `Model<T>` directly
- `UserService→UserRepository`, `BoardService→BoardRepository+EventEmitter2`, `ProjectsService→ProjectRepository+BoardService+EventEmitter2`, `TasksService→TaskRepository+ProjectsService`
- Cascade deletes via `@nestjs/event-emitter`: `Board→Projects→Tasks` (unidirectional, no `forwardRef`)
- `AllExceptionsFilter` as `APP_FILTER` — controllers do NOT use try-catch
- Tests: manual constructor instantiation with `vi.fn()` mocks, NOT `TestingModule`

## Naming Conventions

| Type                | Convention  | Example                   |
| ------------------- | ----------- | ------------------------- |
| Components (web)    | PascalCase  | `DatePicker.tsx`          |
| Components (mobile) | kebab-case  | `board-card.tsx`          |
| Utilities           | camelCase   | `dateUtils.ts`            |
| Constants           | UPPER_SNAKE | `API_ENDPOINTS.ts`        |
| Types               | PascalCase  | `UserData`, `ApiResponse` |
| Hooks (mobile)      | kebab-case  | `use-auth.ts`             |

### Export Pattern

```typescript
// Packages are consumed from source: "exports": { ".": { "types": "./src/index.ts", "default": "./src/index.ts" } }
// Usage: import { Card, YStack } from "@repo/ui";  import { Form, Input } from "@repo/forms";
```

## Essential Commands

```bash
pnpm install          # Install all dependencies
pnpm lint --fix       # Fix lint errors
pnpm test             # Run tests
pnpm build            # Build for production
pnpm turbo clean      # Clean build cache
pnpm lint-staged      # Run linter and formatter (stage files first)
```

> [!NOTE]
> Dev server is already running via `pnpm dev`. API uses Rspack with auto hot reload.

## Package Conventions

- Packages are private, source-consumed (`main`/`exports` → `src/`), scripts: `build` (`tsgo --noEmit`), `test` (`vitest run`), `lint`, `format`
- tsconfig: `extends: "@repo/config/tsconfig/base.json"` (apps: `@repo/config/tsconfig/app.json`)
- Tests sit next to source as `*.test.ts(x)`; `vitest.config.ts` uses `createVitestConfig` from `@repo/config/vitest` with `@repo/test-utils/setup`
- Shared dependency versions go through `catalog:` in `pnpm-workspace.yaml`

## Known Pitfalls

> [!CAUTION]
> **next-intl Navigation**: `router.push()`/`router.replace()` from `@/i18n/navigation` auto-prepends locale. Pass locale-free paths like `"/boards"`, NOT `"/en/boards"`.

> [!NOTE]
> **Single QueryClient**: Only `providers/client-providers.tsx` creates the QueryClient. Do not create a second instance elsewhere.

> [!CAUTION]
> **Mobile auth uses SecureStore, NOT AsyncStorage**: `apps/mobile/stores/auth.ts` uses `expo-secure-store`. Never use AsyncStorage for auth tokens. (AsyncStorage IS used for non-sensitive preferences: theme, language.)

> [!CAUTION]
> **Mobile API clients use fetchWithAuth**: All API calls go through `lib/api/fetch-with-auth.ts`. Never use raw `fetch()` for authenticated endpoints. It handles token injection, 401 auto-logout, and error parsing.

> [!CAUTION]
> **Mobile query key factories**: Hooks use structured key factories (`BOARD_KEYS`, `PROJECT_KEYS`, `TASK_KEYS`). When adding new queries, follow the existing pattern: `all → lists → list(filters) → details → detail(id)`. Invalidation must use the correct key level.

> [!CAUTION]
> **Mobile theme colors**: Never hardcode colors in mobile components. Use Tamagui theme tokens (`$background`, `$color`, etc.) or `useTheme()` for inline styles. Hardcoded HSL values in header/tab bar configs are the only exception (navigation chrome).

> [!CAUTION]
> **Mobile forms use formSheet presentation**: Create/edit screens use `presentation: "formSheet"` with `sheetGrabberVisible`, `headerLeft` cancel, `headerRight` save/create. See `building-native-ui` skill for details.

> [!CAUTION]
> **Mobile useUpdateTask auto-injects lastModifier**: Do NOT pass lastModifier from components — the hook adds `user._id` automatically.

> [!CAUTION]
> **Expo latest SDK + React latest + React Compiler**: No deprecated lifecycle methods or legacy context API.

## Commit Workflow

> [!IMPORTANT]
> Follow [Conventional Commits](https://conventionalcommits.org/): `feat(scope): description` / `fix(scope): description`

1. Stage files: `git add /path/to/your/file`
2. Verify: `pnpm lint-staged && pnpm build --filter=web`
3. Fix all linter errors/warnings
4. Unstage files: `git reset`
5. Suggest commit message (never commit automatically)

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

# Ultracite Code Standards

This project uses **Ultracite**, a zero-config preset that enforces strict code quality standards through automated formatting and linting.

## Quick Reference

- **Format code**: `pnpm exec ultracite fix`
- **Check for issues**: `pnpm exec ultracite check`
- **Diagnose setup**: `pnpm exec ultracite doctor`

Oxlint + Oxfmt (the underlying engine) provides robust linting and formatting. Most issues are automatically fixable.

---

## Core Principles

Write code that is **accessible, performant, type-safe, and maintainable**. Focus on clarity and explicit intent over brevity.

### Type Safety & Explicitness

- Use explicit types for function parameters and return values when they enhance clarity
- Prefer `unknown` over `any` when the type is genuinely unknown
- Use const assertions (`as const`) for immutable values and literal types
- Leverage TypeScript's type narrowing instead of type assertions
- Use meaningful variable names instead of magic numbers - extract constants with descriptive names

### Modern JavaScript/TypeScript

- Use arrow functions for callbacks and short functions
- Prefer `for...of` loops over `.forEach()` and indexed `for` loops
- Use optional chaining (`?.`) and nullish coalescing (`??`) for safer property access
- Prefer template literals over string concatenation
- Use destructuring for object and array assignments
- Use `const` by default, `let` only when reassignment is needed, never `var`

### Async & Promises

- Always `await` promises in async functions - don't forget to use the return value
- Use `async/await` syntax instead of promise chains for better readability
- Handle errors appropriately in async code with try-catch blocks
- Don't use async functions as Promise executors

### React & JSX

- Use function components over class components
- Call hooks at the top level only, never conditionally
- Specify all dependencies in hook dependency arrays correctly
- Use the `key` prop for elements in iterables (prefer unique IDs over array indices)
- Nest children between opening and closing tags instead of passing as props
- Don't define components inside other components
- Use semantic HTML and ARIA attributes for accessibility:
  - Provide meaningful alt text for images
  - Use proper heading hierarchy
  - Add labels for form inputs
  - Include keyboard event handlers alongside mouse events
  - Use semantic elements (`<button>`, `<nav>`, etc.) instead of divs with roles

### Error Handling & Debugging

- Remove `console.log`, `debugger`, and `alert` statements from production code
- Throw `Error` objects with descriptive messages, not strings or other values
- Use `try-catch` blocks meaningfully - don't catch errors just to rethrow them
- Prefer early returns over nested conditionals for error cases

### Code Organization

- Keep functions focused and under reasonable cognitive complexity limits
- Extract complex conditions into well-named boolean variables
- Use early returns to reduce nesting
- Prefer simple conditionals over nested ternary operators
- Group related code together and separate concerns

### Security

- Add `rel="noopener"` when using `target="_blank"` on links
- Avoid `dangerouslySetInnerHTML` unless absolutely necessary
- Don't use `eval()` or assign directly to `document.cookie`
- Validate and sanitize user input

### Performance

- Avoid spread syntax in accumulators within loops
- Use top-level regex literals instead of creating them in loops
- Prefer specific imports over namespace imports
- Avoid barrel files (index files that re-export everything)
- Use proper image components (e.g., Next.js `<Image>`) over `<img>` tags

### Framework-Specific Guidance

**Next.js:**

- Use Next.js `<Image>` component for images
- Use `next/head` or App Router metadata API for head elements
- Use Server Components for async data fetching instead of async Client Components

**React 19+:**

- Use ref as a prop instead of `React.forwardRef`

**Solid/Svelte/Vue/Qwik:**

- Use `class` and `for` attributes (not `className` or `htmlFor`)

---

## Testing

- Write assertions inside `it()` or `test()` blocks
- Avoid done callbacks in async tests - use async/await instead
- Don't use `.only` or `.skip` in committed code
- Keep test suites reasonably flat - avoid excessive `describe` nesting

## When Oxlint + Oxfmt Can't Help

Oxlint + Oxfmt will catch most mechanical issues automatically. Focus your attention on:

1. **Business logic correctness** - Oxlint + Oxfmt can't validate your algorithms
2. **Meaningful naming** - Use descriptive names for functions, variables, and types
3. **Architecture decisions** - Component structure, data flow, and API design
4. **Edge cases** - Handle boundary conditions and error states
5. **User experience** - Accessibility, performance, and usability considerations
6. **Documentation** - Add comments for complex logic, but prefer self-documenting code

---

Most formatting and common issues are automatically fixed by Oxlint + Oxfmt. Run `pnpm exec ultracite fix` before committing to ensure compliance.
