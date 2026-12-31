# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.3.0] — 2026-12-31

### Added

- **Member completion after a dot.** Typing `.` (or `?.`) after a receiver now replaces the flat
  list with that receiver's fields and methods, resolved by `@agentix-e/spel-ts` through the
  active `contextSchema` (variables, root fields and methods, beans, type references, functions
  and call/field chains). Typing a member prefix filters that member list. The completion range
  starts at the member prefix, so the receiver and the dot stay in the expression.
- The completion source now delegates the range to `SpelCompletionEngine.getCompletionResult`,
  so the editor and the engine cannot disagree about where a suggestion starts.
- Member completion resolves collection fields through `elementType` and plain indexes
  (`#order.items[0].`), and the completion range stays on the member prefix for those receivers
  too. First and last selection (`.^[]`, `.$[]`) return one matching element and therefore
  complete that element's members as well; select-all (`.?[]`) and projection (`.![]`) keep a
  collection result and do not. The collection-operator snippets now ship the SpEL spellings,
  with `.$[]` replacing the modifier `.*[]` that the parser rejects.
- The completion suite drives the live CodeMirror editor for indexed, last-selection and
  select-all receivers, and the Playwright Chromium suite repeats the indexed and last-selection
  flows end to end in a real browser.

### Fixed

- **Accepting a suggestion inside an existing name appended to its tail.** The replacement
  range ended at the cursor, so accepting `items` in `#order.it|ems` produced
  `#order.itemsems`. When the cursor sits inside an identifier the result now replaces through
  the end of that identifier, and an auto-closed `)` after a `T(...)` prefix is consumed with
  the rest of the construct so accepting `T(Order)` in `T(Ord|)` leaves one closing
  parenthesis. This branch skips CodeMirror's own filtering and keeps the engine's filtered,
  ordered list.
- **Completions were offered inside string literals.** The engine now returns no items while
  the cursor is inside a single- or double-quoted literal, so the list does not open for text
  such as `'total = #order.`. This relies on `@agentix-e/spel-ts` 2.1.0.
- **Accepting a suggestion rewrote the receiver.** The adapter's range scan treated `.` as a
  name character, so accepting a member of `#StringUtils.is` replaced `#StringUtils.is` instead
  of just `is`. The range now stops after the last dot.
- **The cursor was placed at the wrong position after accepting a plain suggestion.** Every
  suggestion was wrapped in `snippetCompletion`, and a snippet template with no fields leaves
  the cursor before the inserted text. Suggestions without a placeholder are now applied as
  plain strings, which puts the cursor at the end; suggestions with placeholders still use a
  snippet so the first field is selected and Tab moves to the next one.
- **A space did not close the completion list.** The result declared `validFor` as a broad
  pattern and the source offered options at any position, so the list stayed open. The result
  is valid only while an identifier character continues the token and the source returns null
  when there is nothing completable at an implicit query. A dot ends the validity so CodeMirror
  queries the source again for the member list.

### Changed

- **Requires `@agentix-e/spel-ts` 2.1.0 or later** for member completion; the dependency range
  is bumped when 2.1.0 is published. The adapter uses `getCompletionResult`, which does not
  exist in 2.0.x. CI builds the pinned 2.1.0 commit from source temporarily so the suite tests
  the real change before the npm release.
- `docs/integration.md` documents member completion, filtering, placeholder navigation and the
  2.1.0 dependency.
- Runtime and development dependencies were refreshed (`@codemirror/*`, `@agentix-e/nl2spel`
  1.6, `vite` 8.4.6, `vitest` 4.1.12), closing every open lockfile advisory. The offline
  integration test now uses `amount > 500`, a form nl2spel resolves as a pattern instead of the
  earlier mis-translation of "greater than" to equality.
- Live DeepSeek tests report a provider 401 as an explicit skip naming the rejected credential
  instead of a code failure; a stale repository-level `DEEPSEEK_API_KEY` was shadowing the
  organization secret. Every other provider error still fails the test.

## [1.2.1] — 2026-09-14

### Fixed

- **The completion range was found with a scan that was quadratic in the line length.** The adapter
  asked CodeMirror for it with `matchBefore(/[\p{L}\p{N}_$#@.]*$/u)`, and a character class
  quantified and anchored at the cursor is retried from every offset of a long run of name
  characters whose end the anchor then rejects: measured at 662 ms for a 32 000-character line,
  four times the work for twice the line. A document kept on one line reaches that, and the editor
  is embedded in someone else's page, so the cost is theirs. The range is now walked back over the
  run once, and it starts at the same offset — including the case with no name before the cursor,
  where `matchBefore` answered null and the fallback supplied the cursor position.

### Changed

- `@agentix-e/spel-ts` moves to **2.0.2** in the lockfile. The declared range already allowed it.
  This package uses spel-ts at runtime — the tokenizer and `TokenKind` for the grammar, the parser
  behind lint and hover, and the completion, formatter and diagnostic engines — so the move is
  verified by the suite rather than assumed, and the two behaviours 2.0.2 changes (`%c` in
  `String.format`, and the engine's own prefix scan) are both outside what this package calls.

## [1.2.0] — 2026-09-13
### Added
- `docs/integration.md` — embedding, theming, accessibility, and how to call a provider
  without shipping its key to the browser.
- Ten `--spel-token-*` custom properties, one per token class, so the syntax palette can be
  replaced from CSS.

### Changed
- **`@agentix-e/spel-ts` moves to `^2.0.0`.** This package uses spel-ts at runtime — the
  tokenizer and `TokenKind` for the grammar, the parser behind lint and hover, and the
  completion, formatter and diagnostic engines — so the major bump is a real dependency
  change rather than a formality. `TokenKind`'s ordinals are renumbered in 2.0.0 and an
  unsuffixed integer literal above `int` range is no longer accepted. The grammar refers
  to members by name and no literal above `int` range appears anywhere in this package's
  sources or tests, so neither change should reach its behaviour — and the suite, not
  that reasoning, is what establishes it.
- `typecheck` now also checks the tests, which `tsconfig.json` had excluded by including
  `src` alone. Fifty-two errors surfaced, all of them real, and are fixed.
- Coverage thresholds raised to 95 on all four dimensions, from 85/80/85/85.

### Fixed
- **`true`, `false`, `null`, `and`, `or`, `matches`, `between`, `instanceof` and `new`
  were painted as ordinary variables.** spel-ts 2.0.0 moved those words out of its
  tokenizer — it resolves them in the parser, with `equalsIgnoreCase`, which is also
  what lets a field be called `and` — so all nine now arrive as `IDENTIFIER` instead of
  token kinds of their own. The grammar decides them from the text, and only when they
  are not names: `#and` is still a variable and `obj.and` still a property.
- **`div` was painted as nothing.** spel-ts 2.0.0 gives the textual division operator a
  token kind of its own and the style table had no case for it, so `a div b` left it
  unstyled. `a mod b` was already covered; the two now behave alike.
- **Syntax highlighting did nothing.** `spelLanguage()` wrapped the stream parser in a
  `LanguageSupport` without a highlight style, and `LanguageSupport` installs none of its
  own, so every token was tagged and none was coloured. The style is now part of the
  language support.
- **Accepting a completion typed a placeholder into the document.** The engine describes
  insertions as snippets (`T($1)`, `between {$1, $2}`, `$1 ? $2 : $3`), which were passed
  to CodeMirror's `apply` as plain strings. They are translated to CodeMirror's field
  syntax and applied as snippets, so the placeholders became tab-through fields.
- **A completion replaced only the ASCII tail of a reference.** The prefix was matched with
  `\w`, so completing `#order.amo` inserted after `amo` instead of replacing the
  reference, and a field named in Chinese was not treated as part of the token at all.
- **The completion list stayed open where no token continues.** `validFor` was `() => true`,
  which claims every position — including the space that ends a name.
- **Assigning `value` did not reach the document.** `setValue()` dispatched, but
  `el.value = …` and the `value` attribute only updated the element's state, so a
  declarative binding showed the previous expression.
- **The highlighter's token cache was shared by every document.** The tokenizer, token list
  and cursor lived in a closure rather than in the state CodeMirror passes per document, so
  two parses interleaved and each replaced the other's tokens.
- **Two nested textboxes for one editable region.** The wrapper carried `role="textbox"`
  and `tabindex="0"` while CodeMirror's content already carries `role="textbox"`; the label
  and disabled state now live on the content element, and the wrapper is no longer a
  separate tab stop.
- **Gutter text was below the contrast floor.** `#9ca3af` on `#f9fafb` measured 2.43:1;
  the default is now `#5b6472`, which measures 5.72:1.
- **A diagnostic outside the document would have taken out every mark.** Ranges from the
  engine are clamped to the document, which CodeMirror requires.
- Test fixtures that did not match the interfaces they claimed: `variables` was written as a
  list, `MethodSchema`/`TypeSchema`/`FunctionSchema` were given a `type` field they do not
  have, and a method key of `toString()` produced the label `toString()()`.

## [1.1.3] — 2026-07-20
### Changed
- Unified badge style with CI/Docs/Coverage/License/TypeScript/Node.js badges
- Added GitHub Pages deployment job to CI (TypeDoc + coverage)
- Added `typedoc.json` for API docs generation
- Added SEO-optimized GitHub Pages landing page
- Bumped `spel-ts` to `^1.2.2`, `nl2spel` to `^1.3.0`

## [1.1.2] — 2026-07-19
### Changed
- Updated `nl2spel` dependency to `^1.2.2`

## [1.1.1] — 2026-07-19
### Fixed
- Removed arbitrary depth limit

## [1.1.0] — 2026-07-18
### Added
- Recursive context schema extraction
- NL2SpEL integration documentation and interactive demo page

## [1.0.0] — 2026-07-17
### Added
- 100% language service coverage (completion, diagnostics, hover, formatting)
- OIDC npm provenance publishing
- Playwright browser tests + nl2spel integration tests
- `getEditorView()` method for direct CodeMirror access

### Changed
- `strictFunctionTypes` enabled
- Coverage thresholds raised to 85/80/85/85
- Vitest upgraded to v3.x
- CI: fixed browser-tests job (ESM needs bundler)

## [0.1.1] — 2026-07-14
### Changed
- Code quality: unused imports, config consistency, type safety
- CI: explicit pnpm version 10.28.2
- Restored npm badge

### Fixed
- Package.json repo URL
- Cross-repo ecosystem coherence (links, consistency, badges)

## [0.1.0] — 2026-07-12
### Added
- Initial release: Web-embeddable SpEL editor Web Component
- CodeMirror 6 integration with syntax highlighting
- Auto-completion adapter (spel-ts powered)
- Real-time diagnostics / lint adapter
- Hover tooltips adapter
- SpEL grammar tokenizer (StreamLanguage)
- `validate` event with `SpelDiagnostic` detail
- `change` event with `value` and `isValid` detail
- 12 CSS custom properties for non-invasive theming
- Framework-agnostic Web Component (`<spel-editor>`)
- Programmatic API: `getValue()`, `setValue()`, `validate()`, `format()`, `insertSnippet()`, `getEditorView()`

---
*Format based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).*
