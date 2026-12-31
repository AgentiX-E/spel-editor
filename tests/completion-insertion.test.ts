/**
 * What a completion inserts, and when the list stays valid.
 *
 * Two defects are covered here.
 *
 * `insertText` in `@agentix-e/spel-ts` carries snippet placeholders (`T($1)`,
 * `between {$1, $2}`). Passing that string straight to `apply` inserts it
 * **literally**, so accepting the completion for `T(...)` typed `T($1)` into the
 * document. CodeMirror's snippet syntax is `${1}` / `${1:default}`, so the adapter
 * has to translate.
 *
 * The completion result also declared `validFor: () => true`, meaning "these
 * options stay valid at any position". CodeMirror trusts that and keeps the list
 * open as the user types anything, including a space, which is a position no SpEL
 * token continues.
 */
import { describe, it, expect } from 'vitest';
import {
  CompletionContext,
  insertCompletionText,
  type Completion,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { ContextSchema } from '@agentix-e/spel-ts';
import { hasNextSnippetField } from '@codemirror/autocomplete';

import { spelCompletion } from '../src/cm6/completion-source.js';
import { toCm6Snippet } from '../src/cm6/snippet.js';

/** Ask the source for its options at `pos`. */
function completionsAt(doc: string, pos = doc.length): CompletionResult {
  const source = spelCompletion(() => null);
  const state = EditorState.create({ doc });
  const result = source(new CompletionContext(state, pos, true));
  if (!result || typeof (result as Promise<unknown>).then === 'function') {
    throw new Error('spelCompletion must return a CompletionResult synchronously');
  }
  return result as CompletionResult;
}

function optionFor(label: string): Completion {
  const item = completionsAt('').options.find((option) => option.label === label);
  if (!item) throw new Error(`no completion labelled ${label}`);
  return item;
}

/** Apply a completion to a fresh editor and return the resulting document. */
function applyTo(
  item: Completion,
  doc = '',
  from = doc.length,
  to = doc.length,
): { text: string; view: EditorView } {
  const host = document.body.appendChild(document.createElement('div'));
  const view = new EditorView({
    state: EditorState.create({ doc, selection: { anchor: from } }),
    parent: host,
  });
  if (typeof item.apply === 'string') {
    // CodeMirror applies a string completion by replacing the range and
    // placing the cursor at the end of the inserted text.
    view.dispatch(insertCompletionText(view.state, item.apply, from, to));
  } else {
    if (typeof item.apply !== 'function') {
      throw new Error(`completion ${item.label} has no apply`);
    }
    item.apply(view, item, from, to);
  }
  return { text: view.state.sliceDoc(), view };
}

describe('toCm6Snippet', () => {
  it('converts positional placeholders to CodeMirror field syntax', () => {
    expect(toCm6Snippet('T($1)')).toBe('T(${1})');
    expect(toCm6Snippet('?: $1')).toBe('?: ${1}');
    expect(toCm6Snippet('$1 ? $2 : $3')).toBe('${1} ? ${2} : ${3}');
  });

  it('leaves surrounding braces alone, since only a braced placeholder is a field', () => {
    expect(toCm6Snippet('between {$1, $2}')).toBe('between {${1}, ${2}}');
  });

  it('is a no-op for text with no placeholder', () => {
    expect(toCm6Snippet('null')).toBe('null');
    expect(toCm6Snippet('matches')).toBe('matches');
  });

  it('handles a double-digit field number without mangling it', () => {
    expect(toCm6Snippet('$10')).toBe('${10}');
  });

  it('does not turn a bare dollar sign into a field', () => {
    expect(toCm6Snippet('cost $')).toBe('cost $');
  });
});

describe('completion insertion', () => {
  it('inserts T() with the cursor inside the parentheses, not a literal placeholder', () => {
    const item = optionFor('T()');
    const { text, view } = applyTo(item);
    expect(text).toBe('T()');
    expect(text).not.toContain('$');
    // The first field is selected, so the cursor sits where the type name goes.
    expect(view.state.selection.main.from).toBe(2);
  });

  it('inserts a matches() snippet with quoted, focusable content', () => {
    const item = optionFor('matches');
    const { text, view } = applyTo(item);
    expect(text).toBe("matches ''");
    expect(view.state.selection.main.from).toBe("matches '".length);
  });

  it('gives between two tab stops, in order', () => {
    const item = optionFor('between');
    const { text, view } = applyTo(item);
    expect(text).toBe('between {, }');
    expect(hasNextSnippetField(view.state)).toBe(true);
  });

  it('inserts the elvis operator with a trailing field', () => {
    const item = optionFor('?:');
    const { text } = applyTo(item);
    expect(text).toBe('?: ');
  });

  it('inserts the ternary with three fields', () => {
    const item = optionFor('?: ternary');
    const { text, view } = applyTo(item);
    expect(text).toBe(' ?  : ');
    expect(hasNextSnippetField(view.state)).toBe(true);
  });

  it('inserts a projection with a field inside the brackets', () => {
    const item = optionFor('.?[]');
    const { text, view } = applyTo(item);
    expect(text).toBe('.?[]');
    expect(view.state.selection.main.from).toBe(3);
  });

  it('offers the SpEL last-selection snippet instead of the rejected .*[]', () => {
    const labels = completionsAt('').options.map((option) => option.label);
    expect(labels).toContain('.$[]');
    expect(labels).toContain('.^[]');
    expect(labels).not.toContain('.*[]');
  });

  it('inserts a last selection with its placeholder inside the brackets', () => {
    const item = optionFor('.$[]');
    const { text, view } = applyTo(item);
    expect(text).toBe('.$[]');
    // The single placeholder is selected inside the brackets, so typing fills the predicate.
    expect(view.state.selection.main.from).toBe('.$['.length);
    expect(view.state.selection.main.to).toBe('.$['.length);
  });

  it('applies an option with no placeholder as a plain string, cursor at the end', () => {
    const item = optionFor('null');
    expect(typeof item.apply).toBe('string');
    const { text, view } = applyTo(item);
    expect(text).toBe('null');
    expect(view.state.selection.main.from).toBe('null'.length);
    expect(view.state.selection.main.empty).toBe(true);
  });

  it('replaces only the member prefix, leaving the receiver and dot in place', () => {
    // `#order.amo` is `#order.` plus the member prefix `amo`. CodeMirror replaces
    // from the start of `amo`, so accepting a member never rewrites the receiver.
    const result = completionsAt('#order.amo');
    expect(result.from).toBe('#order.'.length);
  });

  it('treats a non-ASCII identifier as part of the token', () => {
    const result = completionsAt('年龄');
    expect(result.from).toBe(0);
  });

  it('places the cursor at the end of inserted plain member text', () => {
    const schema = {
      root: { name: 'root', type: 'Order', fields: {}, methods: {} },
      variables: { order: { type: 'Order' } },
      beans: {},
      types: {
        Order: {
          className: 'com.example.Order',
          methods: {
            isEmpty: { returnType: 'boolean', params: [] },
          },
        },
      },
      functions: {},
    };
    const state = EditorState.create({ doc: '#order.is' });
    const result = spelCompletion(() => schema)(
      new CompletionContext(state, state.doc.length, true),
    ) as CompletionResult;
    expect(result.from).toBe('#order.'.length);
    const item = result.options.find((option) => option.label === 'isEmpty()');
    if (!item) throw new Error('no member completion for isEmpty()');
    const { text, view } = applyTo(item, '#order.is', '#order.'.length);
    expect(text).toBe('#order.isEmpty()');
    expect(view.state.selection.main.from).toBe(text.length);
  });
});

describe('completing inside an existing name', () => {
  const orderSchema: ContextSchema = {
    root: { name: 'root', type: 'Root', fields: {}, methods: {} },
    variables: { order: { type: 'Order' } },
    beans: {},
    types: {
      Order: {
        className: 'com.example.Order',
        fields: { items: { type: 'array', elementType: 'Item' } },
      },
      Item: { fields: { sku: { type: 'string' } } },
    },
    functions: {},
  };

  function resultIn(doc: string, pos: number, schema?: ContextSchema): CompletionResult {
    const state = EditorState.create({ doc, selection: { anchor: pos } });
    const source = spelCompletion(schema ? () => schema : undefined);
    const result = source(new CompletionContext(state, pos, true));
    if (!result || typeof (result as Promise<unknown>).then === 'function') {
      throw new Error('spelCompletion must return a CompletionResult synchronously');
    }
    return result as CompletionResult;
  }

  it('replaces a member name through its end when the cursor sits inside it', () => {
    const doc = '#order.items';
    const result = resultIn(doc, '#order.it'.length, orderSchema);
    expect(result.from).toBe('#order.'.length);
    expect(result.to).toBe(doc.length);
    expect(result.filter).toBe(false);
    expect(result.validFor).toBeUndefined();
    const item = result.options.find((option) => option.label === 'items');
    if (!item) throw new Error('no completion for items');
    const { text, view } = applyTo(item, doc, result.from, result.to);
    expect(text).toBe('#order.items');
    expect(view.state.selection.main.head).toBe(doc.length);
  });

  it('keeps the default end-of-token range and filtering when the cursor is at the end', () => {
    const result = resultIn('#order.items.', '#order.items.'.length, orderSchema);
    expect(result.to).toBeUndefined();
    expect(result.filter).toBeUndefined();
    expect(result.validFor).toBeInstanceOf(RegExp);
  });

  it('replaces an auto-closed type-reference parenthesis instead of duplicating it', () => {
    const schema: ContextSchema = {
      root: null,
      variables: {},
      beans: {},
      types: { Order: { fields: {} } },
      functions: {},
    };
    const doc = 'T(Ord)';
    const result = resultIn(doc, doc.length - 1, schema);
    expect(result.from).toBe(0);
    expect(result.to).toBe(doc.length);
    const item = result.options.find((option) => option.label === 'T(Order)');
    if (!item) throw new Error('no completion for T(Order)');
    const { text, view } = applyTo(item, doc, 0, result.to);
    expect(text).toBe('T(Order)');
    expect(view.state.selection.main.head).toBe('T(Order)'.length);
  });

  it('replaces the empty auto-closed parentheses with a type-reference snippet', () => {
    const schema: ContextSchema = {
      root: null,
      variables: {},
      beans: {},
      types: { Order: { fields: {} } },
      functions: {},
    };
    const result = resultIn('T()', 2, schema);
    expect(result.to).toBe(3);
    const item = result.options.find((option) => option.label === 'T()');
    if (!item) throw new Error('no completion for the T() keyword');
    const { text, view } = applyTo(item, 'T()', 0, result.to);
    expect(text).toBe('T()');
    expect(view.state.selection.main.head).toBe(2);
    expect(view.state.selection.main.empty).toBe(true);
  });
});

describe('completion validity', () => {
  const staysValid = (validFor: CompletionResult['validFor'], text: string): boolean => {
    if (validFor instanceof RegExp) return validFor.test(text);
    if (typeof validFor === 'function')
      return validFor(text, 0, text.length, EditorState.create({}));
    return true;
  };

  it('stays valid while the token continues', () => {
    const result = completionsAt('');
    expect(staysValid(result.validFor, 'amount')).toBe(true);
    expect(staysValid(result.validFor, '#order')).toBe(true);
  });

  it('ends the result at a dot so the member list is queried again', () => {
    const result = completionsAt('');
    expect(staysValid(result.validFor, '#order.')).toBe(false);
  });

  it('does not claim validity at a position no token continues', () => {
    const result = completionsAt('');
    expect(staysValid(result.validFor, 'a b')).toBe(false);
    expect(staysValid(result.validFor, '1 + 2')).toBe(false);
    expect(staysValid(result.validFor, 'a ')).toBe(false);
  });
});
