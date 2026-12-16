# Coding Standards

Judgement-call rules for reviewing changes to `web/`. The reviewer applies
every rule to every hunk in the diff and cites the rule's heading for each
finding.

Tooling already enforces formatting (Prettier), `consistent-type-imports`,
`no-only-tests`, and `strict` TypeScript. Run `npm run lint` and
`npm run typecheck` from `web/` rather than re-checking those by eye.

## Correctness and reliability

- **Explicit error handling.** Validate inputs, handle edge cases (including
  failed API calls), and fail in predictable, observable ways. Log errors for
  Bugsnag. A `catch` that drops the error, or only calls `console.error`, is a
  finding. Errors the user can't recover from go to
  `logError(Severity.error, …)` (which forwards to Bugsnag), and the user sees
  a message or fallback.
- **DRY (don't repeat yourself): one owner per behaviour.** We don't want
  duplicate logic that risks drift and inconsistent behavior over time. When
  new code does something an existing handler, callback, or hook already does,
  that's a duplicate path. Two paths drift apart and cause double callbacks.
  Route through the existing owner, or add a comment explaining why it can't
  be relied on there.
- **Gated desktop modules.** Modules that are expected to run on the desktop
  are gated with `isElectron` or ipc.
- **IPC methods return values.** Return values must be scalars or strings, or
  arrays containing scalars or strings. Objects must be stringified in the
  Electron main process and rehydrated upon return.
- **Keep data flow predictable.** We want single sources of truth. If data
  could be stale, we should try to make that clear to the reader. In React,
  prefer immutable updates and explicit state transitions.
- **Keep async behavior safe and understandable.** Use `async`/`await` style
  syntax when it is more readable. Consider `useReducer` in complicated
  situations with loading, success, and error states.
- **No debug logging.** A `console.log` should not be added unless it's behind
  a debug flag or has a comment saying why it stays.
- **No stale async results.** Apply an async result only if it's still
  current: a cancelled flag or `AbortController` set in effect cleanup, or a
  request id compared before `setState`. Otherwise a slower earlier request can
  overwrite a newer one, or update an unmounted component.

## Tests

- **UI tests: test behavior, not implementation.** Test behavior as the user
  sees it (roles, text), not implementation details (internal state, hook
  calls).
- **Business logic testing.** In addition to the interactions, it is good to
  verify that functions perform as expected so they can be relied on.
- **Pure helpers: test boundary cases.** Unit tests for pure helpers cover the
  boundary cases: empty input, zero length, and clamping at each end.

## Readability and maintainability

- **Clear variable names.** The goal is for the reader to know what it is or
  does from the name. Err descriptive, but with the context in mind. If it
  cannot be summed up in a few words, it should probably be broken up (for
  example, into multiple functions).
- **Naming conventions.** Components use `PascalCase`, hooks `useX`, internal
  handlers `handleX`, and callback props `onX`. Wavesurfer hook methods keep
  the existing `ws` prefix.
- **Testable helpers get their own file.** Every individually testable helper
  function should be in its own file (except for those that need to be in
  React components or hooks).
- **Named constants.** A repeated literal such as a colour, timeout,
  threshold, or id prefix becomes a named constant in the module that owns it.
- **Comments say why.** Comments should not say what the code does, only why.
  Comments should not be added if their content is already readable from the
  code and tests. AI agents should not write comments that are more than 3
  lines long. Requirements should be documented by tests.
- **Number of args/props.** Prefer to keep the total number of props or
  arguments a component or function receives to no more than 12. Exceptions
  are allowed.
- **Small, focused functions.** Keep functions small and focused. A function
  or class should do one thing well and have a clear responsibility.
- **Side effects.** Functions should avoid hidden mutations when possible.
- **Consistency.** We should prefer shared conventions and doing things
  similarly across the repo.

## State

- **Local first.** State lives in the lowest component that needs it, and is
  lifted only when a sibling needs it too.
- **Single source of truth.** AI reviewers should flag anything that appears to violate the
  single source of truth principle.
- **Contexts.** React component props drilled more than 2 levels deep should
  use a context instead. Contexts should be logically grouped. A human
  reviewer should look over every added context.
- **Related flags become one union.** Two or more booleans that cannot all be
  true together become one `status` union, so that impossible combinations
  cannot be represented.
- **Immutability.** Update state and Redux by creating new objects and arrays
  (spread, `map`, `filter`). Mutating in place (`push`, `splice`, assigning a
  property) and then passing it to a setter or `dispatch` can skip the
  re-render or leak the change to other readers. Exception: Orbit memory
  records, which Orbit mutates itself.
- **State and ref stay in sync through one setter.** When a value needs both
  state (for renders) and a ref (for callbacks that must read the latest value),
  the raw setter gets an `x` suffix and one setter updates both:
  `const setFoo = (v) => { setFoox(v); fooRef.current = v; };`. The finding is
  assigning `fooRef.current` anywhere else, or a `useEffect` that mirrors the
  state into the ref. Examples: `setFilechanged` in `MediaRecord.tsx`.

## Effects

Source: <https://react.dev/learn/you-might-not-need-an-effect>.

- **Sync with an external system.** An effect exists only to sync with an
  external system: wavesurfer, the DOM, timers, Orbit/IndexedDB, Electron IPC,
  a network subscription. Every other effect is a finding.
- **Derived values** come from render, or from `useMemo` when the work is
  expensive. Examples: filtered lists, flags such as admin or offline, labels.
  The finding is state set from an effect that only copies or reshapes props,
  Redux values, or other state.
- **Event-driven logic** runs in the handler that caused it. This covers
  navigation, notifying a parent (`onChange`, `onToolChanged`), and work after
  a mutation such as selecting what was just pasted.
- **Effect chains**, where one effect sets state that triggers the next,
  collapse into one computation or one handler.
- **Resetting state when a prop changes** uses a `key` on the child, not an
  effect that watches the prop.
- **Cleanup** comes with every subscription, listener, and timer an effect
  starts.
- **Navigation** happens in the handler. The finding is a target path stored
  in state and navigated to during render.

## Other React-specific

- **Small components and hook separation.** Prefer a breakdown into small
  presentational components and isolated logic hooks. A component should have
  one "job": either a visual identity or a logic role.
- **Single responsibility.** If a component needs "and" to describe it, split
  it. Move non-trivial logic into a custom hook named for what it does.
- **Pure helpers.** Arithmetic, parsing, and data-shaping logic goes in an
  exported pure function with its own unit test, as in
  `web/src/crud/audioClipboard.ts`.
- **Parameter objects.** A new function or hook signature with more than about
  four positional parameters takes an options object instead. Existing long
  signatures such as `useWaveSurferRegions` are known debt. A diff that adds
  another positional parameter to one of them is a finding.
- **Return values that are used.** A function returns a value only when at
  least one caller reads it.
- **Flat JSX.** A ternary nested inside another ternary becomes an early
  return or a sub-component.
- **`useMemo` and `useCallback` where they earn it.** Use them for expensive
  work, or to keep a value referentially stable when it feeds a dependency
  array or a memoized child.
- **Favor composition over complexity.** Prefer composing smaller building
  blocks over deeply nested conditionals or giant abstractions. In React, use
  reusable components, custom hooks, and utility functions instead of massive
  monolithic components.
- **Function components.** New components are function components with hooks.
  Error boundaries are the exception (React still requires a class). Type
  props on the parameter, `function X(props: XProps)`, not `React.FC<XProps>`.
- **Stable list keys.** A `key` comes from a stable id, not the array index,
  unless the list never reorders, inserts, or deletes. Index keys make React
  reuse the wrong row's state after a change.
- **Combine `sx` with an array, not a spread.** Default a received `sx` to `[]`
  and pass `sx={[{ ...defaults }, ...[sx].flat()]}` (caller wins) or
  `sx={[...[sx].flat(), { ...overrides }]}` (component wins), as in
  [MUI's "Passing the sx prop"](https://mui.com/system/getting-started/the-sx-prop/#passing-the-sx-prop),
  because `sx` may be an array or a theme function, which a spread silently
  drops.

## TypeScript

- **Type everything that matters.** In TypeScript, use explicit types and
  interfaces for function parameters, props, state, and API responses. Avoid
  `any` unless truly necessary; use `unknown` and narrow it. This catches bugs
  earlier and makes refactoring safer.
- **Derived types.** Build new types with `Pick`, `Omit`, `ReturnType`, or
  `ComponentProps<typeof X>` rather than restating an existing shape. Name a
  shape the second time it appears inline.
- **Validated boundaries.** Validate data from Aero APIs or other external
  data, but trust our own.
- **Type desktop calls.** `MainAPI` is a type that captures the possible IPC
  function calling sequence. New calls, or calls to existing desktop
  functions, follow the pattern of using preload and `ipcMethods` to make the
  connection. Don't cast around `MainAPI`, and new IPC signatures avoid
  `Promise<unknown>`.

## Localized strings

[docs/ai/localization.md](docs/ai/localization.md) is the source of truth.
Read it.

- **Read strings in the rendering component.** Localized strings, and JSX
  built from them, are read with `useSelector` in the component that renders
  them. They are never kept in `useState`, a ref, or context state, because a
  snapshot there goes stale when the language changes. User-visible text is
  never a string literal; see its "No hardcoded user-visible text" rule.
- **Read the language from Redux.** Get the current language with
  `useSelector((state: IState) => state.strings.lang)`, not global state.
- **XLIFF entries: alphabetical, with source file.** Keep trans-units
  alphabetical by id within each group. New English units have an empty
  `<target/>` and a context-group pointing to the file that uses the string.
- **Aria labels reuse visible labels.** When feasible, an `aria-label` reuses
  the string already shown as the control's visible label (header, field
  label, button text, tooltip) instead of adding a new XLIFF unit.
- **Don't hand-edit generated string files.**
  `web/src/store/localization/model.tsx` and `reducers.tsx` are generated by
  the localization tool; hand edits get overwritten on the next run.

## Orbit

- **Reactive reads use `useOrbitData`.** Orbit memory is mutated in place, so
  reading `memory.cache.query` during render won't re-render the component
  when data changes. Render-time reads use `useOrbitData('table')`. One-off
  reads in an event handler or async action may query `memory.cache` directly.
- **Cheap Orbit subscriptions.** Each `useOrbitData` call opens its own live
  query and returns the whole table. Don't call it in a component rendered
  once per row or list item, and wrap filtering or joining its result in
  `useMemo`. Read the table once in a parent or hook and pass the derived
  records down.

## Additional official React doc guidance

### State

Sources: <https://react.dev/learn/choosing-the-state-structure>,
<https://react.dev/learn/sharing-state-between-components>,
<https://react.dev/learn/preserving-and-resetting-state>.

- **Group related state.** If you always update two or more state variables
  at the same time, consider merging them into a single state variable. (If
  your state variable is an object, remember that you can't update only one
  field in it without explicitly copying the other fields.)
- **Avoid duplication in state.** When the same data is duplicated between
  multiple state variables, or within nested objects, it is difficult to keep
  them in sync. Reduce duplication when you can.
- **Avoid deeply nested state.** Deeply hierarchical state is not very
  convenient to update. When possible, prefer to structure state in a flat
  way.
- **Props in state.** Don't put props into state unless you specifically want
  to prevent updates.
- **Selection state.** For UI patterns like selection, store in state the ID
  or index rather than the object itself.
- **Controlled vs uncontrolled.** It's useful to consider components as
  "controlled" (driven by props) or "uncontrolled" (driven by state).
- **Nested component definitions.** Don't nest component definitions, or
  you'll reset state by accident.

### Refs

Sources: <https://react.dev/learn/referencing-values-with-refs>,
<https://react.dev/learn/manipulating-the-dom-with-refs>.

- **Escape hatch.** Use refs as an escape hatch, not for most logic and data
  flow.
- **Non-rendering information.** Use refs to remember information that does
  not trigger new renders.
- **Retaining between re-renders.** Use refs to retain information between
  re-renders.
- **External systems.** Use refs when working with external systems and
  browser APIs that don't impact appearance.
- **DOM elements.** Use refs to access DOM elements, for example to focus,
  scroll to, or measure them. But avoid changing DOM nodes managed by React,
  and if you do, only modify parts that React has no reason to update.
- **`ref.current` during rendering.** Don't read or write `ref.current` during
  rendering.
- **Where to access refs.** Usually, you will access refs from event handlers.
  If you want to do something with a ref, but there is no particular event to
  do it in, you might need an Effect.

### Custom hooks

Source: <https://react.dev/learn/reusing-logic-with-custom-hooks>.

- **Some duplication is fine.** Not every bit needs to be in a custom hook.
- **Wrapping Effects in custom hooks.** Whenever you write an Effect, consider
  whether it would be clearer to also wrap it in a custom Hook. Wrapping it
  into a custom Hook lets you precisely communicate your intent and how the
  data flows through it.
- **Pure custom hooks.** The code of your custom Hooks should be pure, like
  your component's code.
- **Effect Events.** Wrap event handlers received by custom Hooks into Effect
  Events (`useEffectEvent`).
- **Focused custom hooks.** Keep custom Hooks focused on concrete high-level
  use cases.
- **Lifecycle hooks.** Avoid creating and using custom "lifecycle" Hooks.
