/**
 * Live editor completion tests for the member-completion issue.
 *
 * These drive a real `EditorView` with `autocompletion` and the real
 * `spelCompletion` source through input transactions, rather than calling the
 * source directly. They pin the interactive contract:
 *
 * - typing `.` after a receiver switches the list to that receiver's members
 * - typing a member prefix narrows the list
 * - accepting a plain suggestion leaves the cursor at the end of the inserted text
 * - accepting a placeholder suggestion selects its first field and Tab advances
 * - a space ends the token and closes the list
 */
import { afterEach, describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  acceptCompletion,
  autocompletion,
  completionStatus,
  currentCompletions,
  hasNextSnippetField,
  setSelectedCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import { diagnosticCount, forceLinting } from '@codemirror/lint';
import type { ContextSchema } from '@agentix-e/spel-ts';

import '../src/spel-editor.js';
import type { SpelEditor } from '../src/spel-editor.js';
import { spelCompletion } from '../src/cm6/completion-source.js';

const schema: ContextSchema = {
  root: null,
  variables: {
    StringUtils: { type: 'org.springframework.util.StringUtils' },
    order: { type: 'Order' },
  },
  beans: {},
  types: {
    Order: {
      className: 'com.example.Order',
      fields: {
        items: { type: 'array', elementType: 'Item' },
      },
    },
    Item: {
      className: 'com.example.Item',
      fields: {
        sku: { type: 'string' },
        qty: { type: 'number' },
      },
    },
    StringUtils: {
      className: 'org.springframework.util.StringUtils',
      methods: {
        isEmpty: { returnType: 'boolean', params: [] },
        isNotBlank: { returnType: 'boolean', params: [] },
        concat: { returnType: 'string', params: [{ name: 'other', type: 'string' }] },
        compare: {
          returnType: 'number',
          params: [
            { name: 'other', type: 'string' },
            { name: 'ignoreCase', type: 'boolean' },
          ],
        },
      },
    },
  },
  functions: {},
};

const views: EditorView[] = [];
const elements: SpelEditor[] = [];

function createView(doc = ''): EditorView {
  const parent = document.body.appendChild(document.createElement('div'));
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: [
        autocompletion({
          override: [spelCompletion(() => schema)],
          activateOnTypingDelay: 0,
          interactionDelay: 0,
        }),
      ],
    }),
    parent,
  });
  views.push(view);
  return view;
}

/** Insert text at the cursor the way a user typing would. */
function type(view: EditorView, text: string): void {
  const head = view.state.selection.main.head;
  view.dispatch({
    changes: { from: head, insert: text },
    selection: { anchor: head + text.length },
    userEvent: 'input.type',
  });
}

/** Let the autocomplete plugin's debounce and query microtask run. */
async function settle(ms = 20): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** Labels currently offered at the cursor, filtered by CodeMirror. */
function labels(view: EditorView): string[] {
  return currentCompletions(view.state).map((completion) => completion.label);
}

/** Accept the option with `label`, selecting it first if necessary. */
function accept(view: EditorView, label: string): void {
  const index = labels(view).indexOf(label);
  if (index < 0) throw new Error(`no completion labelled ${label}`);
  view.dispatch({ effects: setSelectedCompletion(index) });
  expect(acceptCompletion(view)).toBe(true);
}

/** Press a key through CodeMirror's keymap on the editor content. */
function pressKey(view: EditorView, key: string): void {
  view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  );
}

afterEach(() => {
  for (const view of views.splice(0)) {
    view.destroy();
    view.dom.parentElement?.remove();
  }
  for (const element of elements.splice(0)) {
    element.remove();
  }
});

describe('live editor completion after a dot', () => {
  it('opens the receiver members when the user types a dot', async () => {
    const view = createView();
    type(view, '#StringUtils');
    type(view, '.');
    await settle();

    expect(view.state.sliceDoc()).toBe('#StringUtils.');
    expect(labels(view)).toEqual(expect.arrayContaining(['isEmpty()', 'concat()', 'compare()']));
    expect(labels(view)).not.toContain('.?[]');
  });

  it('keeps the receiver when the user types a member prefix', async () => {
    const view = createView();
    type(view, '#StringUtils.');
    await settle();
    type(view, 'is');
    await settle();

    expect(view.state.sliceDoc()).toBe('#StringUtils.is');
    const offered = labels(view);
    expect(offered).toEqual(expect.arrayContaining(['isEmpty()', 'isNotBlank()']));
    expect(offered).not.toContain('concat()');
  });

  it('accepts a plain member suggestion and leaves the cursor at its end', async () => {
    const view = createView();
    type(view, '#StringUtils.');
    await settle();
    type(view, 'isEmpty');
    await settle();

    accept(view, 'isEmpty()');
    expect(view.state.sliceDoc()).toBe('#StringUtils.isEmpty()');
    expect(view.state.selection.main.head).toBe('#StringUtils.isEmpty()'.length);
    expect(view.state.selection.main.empty).toBe(true);
  });

  it('accepts a placeholder member suggestion at its first field and Tab advances', async () => {
    const view = createView();
    type(view, '#StringUtils.');
    await settle();
    type(view, 'compare');
    await settle();

    accept(view, 'compare()');
    const inserted = '#StringUtils.compare(, )';
    expect(view.state.sliceDoc()).toBe(inserted);
    expect(hasNextSnippetField(view.state)).toBe(true);
    expect(view.state.selection.main.head).toBe('#StringUtils.compare('.length);

    pressKey(view, 'Tab');
    expect(hasNextSnippetField(view.state)).toBe(false);
    expect(view.state.selection.main.head).toBe(inserted.indexOf(', ') + 2);
  });

  it('resolves members after a collection index', async () => {
    const view = createView();
    type(view, '#order.items[0].');
    await settle();

    expect(view.state.sliceDoc()).toBe('#order.items[0].');
    expect(labels(view)).toEqual(expect.arrayContaining(['sku', 'qty']));

    type(view, 'sk');
    await settle();
    accept(view, 'sku');
    expect(view.state.sliceDoc()).toBe('#order.items[0].sku');
    expect(view.state.selection.main.head).toBe('#order.items[0].sku'.length);
  });

  it('narrows to the element after a last selection and completes its members', async () => {
    const view = createView();
    type(view, '#order.items.$[qty > 1].');
    await settle();

    expect(view.state.sliceDoc()).toBe('#order.items.$[qty > 1].');
    expect(labels(view)).toEqual(expect.arrayContaining(['sku', 'qty']));

    type(view, 'sk');
    await settle();
    accept(view, 'sku');
    expect(view.state.sliceDoc()).toBe('#order.items.$[qty > 1].sku');
    expect(view.state.selection.main.head).toBe('#order.items.$[qty > 1].sku'.length);
  });

  it('keeps a select-all result a collection, so no element members are offered', async () => {
    const view = createView();
    type(view, '#order.items.?[qty > 1].');
    await settle();

    expect(completionStatus(view.state)).toBeNull();
    expect(labels(view)).toEqual([]);
  });

  it('does not offer completions inside a string literal', async () => {
    const view = createView();
    type(view, "'#order.");
    await settle();

    expect(view.state.sliceDoc()).toBe("'#order.");
    expect(completionStatus(view.state)).toBeNull();
    expect(labels(view)).toEqual([]);
  });

  it('replaces the rest of the name when accepting in the middle of it', async () => {
    const view = createView('#order.items');
    view.dispatch({ selection: { anchor: '#order.it'.length } });
    expect(startCompletion(view)).toBe(true);
    // An explicit start waits 50 ms before it queries the source.
    await settle(80);

    expect(labels(view)).toContain('items');
    accept(view, 'items');
    expect(view.state.sliceDoc()).toBe('#order.items');
    expect(view.state.selection.main.head).toBe('#order.items'.length);
  });

  it('replaces an auto-closed parenthesis when completing a type reference', async () => {
    const view = createView('T()');
    view.dispatch({ selection: { anchor: 2 } });
    expect(startCompletion(view)).toBe(true);
    await settle(80);

    expect(labels(view)).toContain('T(Order)');
    accept(view, 'T(Order)');
    expect(view.state.sliceDoc()).toBe('T(Order)');
    expect(view.state.selection.main.head).toBe('T(Order)'.length);
  });

  it('closes the list when the user types a space', async () => {
    const view = createView();
    type(view, '#StringUtils.');
    await settle();
    expect(completionStatus(view.state)).toBe('active');
    expect(labels(view)).toEqual(expect.arrayContaining(['isEmpty()']));

    type(view, ' ');
    await settle();
    expect(view.state.sliceDoc()).toBe('#StringUtils. ');
    expect(completionStatus(view.state)).toBeNull();
    expect(labels(view)).toEqual([]);
  });
});

describe('live component completion', () => {
  it('uses the component contextSchema for completion and lint', async () => {
    const element = document.createElement('spel-editor') as SpelEditor;
    document.body.appendChild(element);
    elements.push(element);
    await element.updateComplete;
    element.contextSchema = schema;
    element.setValue('#StringUtils');
    const view = element.getEditorView();
    if (!view) throw new Error('the component did not create an editor');

    const head = view.state.selection.main.head;
    view.dispatch({
      changes: { from: head, insert: '.' },
      selection: { anchor: head + 1 },
      userEvent: 'input.type',
    });
    // The component keeps CodeMirror's default typing debounce (100 ms).
    await settle(150);
    expect(currentCompletions(view.state).map((completion) => completion.label)).toEqual(
      expect.arrayContaining(['isEmpty()', 'concat()']),
    );

    element.setValue('#StringUtils.');
    forceLinting(view);
    await settle(150);
    expect(diagnosticCount(view.state)).toBeGreaterThan(0);
  });
});
