import {
  snippetCompletion,
  type Completion,
  type CompletionSource,
  type CompletionContext,
} from '@codemirror/autocomplete';
import { SpelCompletionEngine, type CompletionItem, type ContextSchema } from '@agentix-e/spel-ts';

import { toCm6Snippet } from './snippet.js';

/**
 * The text a completion result stays valid for.
 *
 * Only identifier characters continue the token. A dot ends one member prefix
 * and starts the next receiver level, so it must invalidate the result and let
 * CodeMirror re-query the source; a space ends the token, the re-query finds
 * nothing completable there, and the list closes.
 */
const TOKEN_VALID_FOR = /^[\p{L}\p{N}_$#@]*$/u;

/**
 * Adapter: spel-ts CompletionEngine → CM6 CompletionSource.
 *
 * The engine owns both the member resolution after a dot and the replacement
 * range: it keeps the receiver and the dot outside the range and reports only
 * the member prefix, so accepting a suggestion never rewrites `#StringUtils`.
 * When a ContextSchema provider is registered, context-aware completions
 * (variables, properties, methods, beans, types, and members after a dot) are
 * included.
 */
export function spelCompletion(getContextSchema?: () => ContextSchema | null): CompletionSource {
  return (context: CompletionContext) => {
    const expression = context.state.sliceDoc();
    const position = context.pos;
    const schema = getContextSchema?.() ?? undefined;

    const result = SpelCompletionEngine.getCompletionResult(expression, position, schema);
    // An empty prefix is only completable right after a dot (member access) or
    // when the user asked for completion explicitly. Everywhere else — most
    // notably after a space — the token is over and the list should close
    // instead of reopening with the full static list.
    const afterMemberDot = position > 0 && expression.charAt(position - 1) === '.';
    if (!context.explicit && result.prefix === '' && !afterMemberDot) return null;

    return {
      from: result.from,
      options: result.items.map((item) => mapToCM6Completion(item)),
      // Stated rather than omitted, so the list stays open only while the cursor is
      // still inside a name. A dot fails the pattern and triggers a fresh query, which
      // is how the list switches from variables to the receiver's members.
      validFor: TOKEN_VALID_FOR,
    };
  };
}

/** Whether an insertion text carries a snippet placeholder such as `$1`. */
const PLACEHOLDER = /\$\d/;

/**
 * Map a spel-ts CompletionItem to a CM6 Completion.
 *
 * A snippet template has to go through `snippetCompletion`: a plain string
 * `apply` would insert the template verbatim, placeholders and all, typing
 * `T($1)` for the `T(...)` item. Templates without placeholders use the string
 * `apply` instead, because CodeMirror only places the cursor at the end of the
 * inserted text for a plain insertion; the snippet path leaves it before the
 * text when there are no fields to select.
 */
function mapToCM6Completion(item: CompletionItem): Completion {
  const completion: Completion = {
    label: item.label,
    type: mapKindToCM6Type(item.kind),
    detail: item.detail,
    info: item.documentation,
    // Higher priority items appear first
    boost: item.sortPriority / 100,
  };
  if (!PLACEHOLDER.test(item.insertText)) {
    return { ...completion, apply: item.insertText };
  }
  return snippetCompletion(toCm6Snippet(item.insertText), completion);
}

function mapKindToCM6Type(kind: string): string {
  switch (kind) {
    case 'keyword':
      return 'keyword';
    case 'operator':
      return 'operator';
    case 'variable':
      return 'variable';
    case 'property':
      return 'property';
    case 'method':
      return 'method';
    case 'function':
      return 'function';
    case 'type':
      return 'type';
    default:
      return 'text';
  }
}
