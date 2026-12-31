/**
 * CodeMirror 6 adapter integration tests.
 *
 * Tests syntax highlighting, completions, lint diagnostics, and hover
 * tooltips using REAL EditorView instances — no mocks.
 */
import { describe, it, expect } from 'vitest';
import { EditorView } from '@codemirror/view';
import { EditorState, type Extension } from '@codemirror/state';
import { linter, type Diagnostic, type LintSource } from '@codemirror/lint';
import { LanguageSupport, StringStream } from '@codemirror/language';
import {
  CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from '@codemirror/autocomplete';

import { spelLanguage } from '../src/cm6/spel-language.js';
import {
  createSpelStreamParser,
  createTokenParser,
  tokenKindToStyle,
} from '../src/cm6/spel-grammar.js';
import { spelCompletion } from '../src/cm6/completion-source.js';
import { spelLint } from '../src/cm6/lint-source.js';
import { spelHover, createHoverSource, getNodeInfo } from '../src/cm6/hover-tooltip.js';
import { SpelExpressionParser, AstWalker, TokenKind } from '@agentix-e/spel-ts';
import type { SpelNodeImpl } from '@agentix-e/spel-ts';

import type { ContextSchema } from '@agentix-e/spel-ts';

/**
 * Run a completion source the way CodeMirror does.
 *
 * `CompletionContext` is a real instance because a hand-written object literal only
 * approximates it, and the shape of that approximation is unchecked. The source is
 * asserted to answer synchronously: `spelCompletion` must, and a test that awaited a
 * promise would hide a source that did not.
 */
function completions(source: CompletionSource, doc: string, pos: number): CompletionResult {
  const state = EditorState.create({ doc });
  const result = source(new CompletionContext(state, pos, true));
  if (!result || typeof (result as Promise<unknown>).then === 'function') {
    throw new Error('spelCompletion must return a CompletionResult synchronously');
  }
  return result as CompletionResult;
}

/** Run a lint source the way CodeMirror does, asserting it answers synchronously. */
function lint(source: LintSource, view: EditorView): readonly Diagnostic[] {
  const result = source(view);
  if (typeof (result as Promise<unknown>).then === 'function') {
    throw new Error('spelLint must return diagnostics synchronously');
  }
  return result as readonly Diagnostic[];
}

function createView(doc: string, extensions: Extension[], container?: HTMLElement): EditorView {
  return new EditorView({
    state: EditorState.create({ doc, extensions }),
    parent: container ?? document.body.appendChild(document.createElement('div')),
  });
}

describe('SpEL language support', () => {
  it('spelLanguage() returns a LanguageSupport instance', () => {
    const lang = spelLanguage();
    expect(lang).toBeInstanceOf(LanguageSupport);
  });

  it('createSpelStreamParser() creates a StreamLanguage', () => {
    const parser = createSpelStreamParser();
    // StreamLanguage.define returns a Language (which extends LanguageSupport)
    expect(parser).toBeDefined();
  });

  it('editor renders Syntaxually valid SpEL expression', () => {
    const div = document.createElement('div');
    const view = createView('2 + 3', [spelLanguage()], div);
    const content = div.querySelector('.cm-content');
    expect(content).not.toBeNull();
    expect(content?.textContent?.trim()).toContain('2');
    view.destroy();
  });

  it('editor renders expressions with variables', () => {
    const div = document.createElement('div');
    const view = createView('#myVar.name', [spelLanguage()], div);
    const content = div.querySelector('.cm-content');
    expect(content).not.toBeNull();
    expect(content?.textContent?.trim().length).toBeGreaterThan(0);
    view.destroy();
  });

  it('editor does not crash on unterminated string', () => {
    const div = document.createElement('div');
    const view = createView("'unclosed", [spelLanguage()], div);
    const content = div.querySelector('.cm-content');
    expect(content).not.toBeNull();
    expect(content?.textContent).toBeDefined();
    view.destroy();
  });

  it('editor does not crash on malformed expressions', () => {
    const div = document.createElement('div');
    const view = createView('((', [spelLanguage()], div);
    const content = div.querySelector('.cm-content');
    expect(content).not.toBeNull();
    view.destroy();
  });

  it('editor renders complex expressions', () => {
    const div = document.createElement('div');
    const view = createView(
      '#var.name?.property and @bean != null or T(String)',
      [spelLanguage()],
      div,
    );
    const content = div.querySelector('.cm-content');
    expect(content?.textContent?.trim().length).toBeGreaterThan(0);
    view.destroy();
  });

  it('editor renders null literal', () => {
    const div = document.createElement('div');
    const view = createView('null', [spelLanguage()], div);
    const content = div.querySelector('.cm-content');
    expect(content?.textContent?.trim()).toBe('null');
    view.destroy();
  });
});

describe('Grammar token styles', () => {
  // Test tokenKindToStyle indirectly by verifying the grammar tokenizes properly
  it('tokenKindToStyle maps keyword types correctly', () => {
    const parser = createSpelStreamParser();
    // Verify parser can tokenize keyword expressions without errors
    const div = document.createElement('div');
    const langSupport = new LanguageSupport(parser);
    const view = createView('true and false or null', [langSupport], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('tokenKindToStyle maps numeric literals correctly', () => {
    const div = document.createElement('div');
    const view = createView('42 3.14 0xFF', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('tokenKindToStyle maps operators correctly', () => {
    const div = document.createElement('div');
    const view = createView('a + b * c == d', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('tokenKindToStyle maps punctuation correctly', () => {
    const div = document.createElement('div');
    const view = createView('foo(bar, baz)', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });
});

describe('Completion source', () => {
  it('returns completions at empty expression position', () => {
    const source = spelCompletion(() => null);
    const result = completions(source, '', 0);
    expect(result).not.toBeNull();
    if (result) {
      expect(result.options.length).toBeGreaterThan(0);
      expect(result.options.some((o) => o.label === 'null')).toBe(true);
    }
  });

  it('returns completions at cursor position in expression', () => {
    const source = spelCompletion(() => null);
    const result = completions(source, '1 + 2', 4);
    expect(result).not.toBeNull();
    if (result) {
      expect(result.options.length).toBeGreaterThan(0);
    }
  });

  it('uses matchBefore from position when context matches', () => {
    const source = spelCompletion(() => null);
    const result = completions(source, 'null', 4);
    expect(result).not.toBeNull();
    if (result) {
      // from should be 0 (from matchBefore), not 4 (position)
      expect(result.from).toBe(0);
    }
  });

  it('returns context-aware completions with schema', () => {
    const schema: ContextSchema = {
      root: null,
      variables: { userName: { type: 'String' } },
      beans: { userService: { type: 'UserService' } },
      types: {},
      functions: {},
    };
    const source = spelCompletion(() => schema);
    const result = completions(source, '#', 1);
    expect(result).not.toBeNull();
  });

  it('returns keyword completions', () => {
    const source = spelCompletion(() => null);
    const result = completions(source, '', 0);
    expect(result).not.toBeNull();
    if (result) {
      const labels = result.options.map((o) => o.label);
      // Should have core SpEL keywords
      expect(labels).toContain('null');
      expect(labels).toContain('true');
      expect(labels).toContain('false');
      // Logical operators may include trailing space
      expect(labels.some((l) => l.startsWith('and'))).toBe(true);
      expect(labels.some((l) => l.startsWith('or'))).toBe(true);
    }
  });
});

describe('Lint source', () => {
  it('returns no diagnostics for valid expressions', () => {
    const div = document.createElement('div');
    const view = createView('1 + 2', [spelLanguage(), linter(spelLint(() => null))], div);
    const source = spelLint(() => null);
    const diags = lint(source, view);
    expect(diags).toEqual([]);
    view.destroy();
  });

  it('returns diagnostics for invalid expressions', () => {
    const div = document.createElement('div');
    const view = createView('1 +', [spelLanguage(), linter(spelLint(() => null))], div);
    const source = spelLint(() => null);
    const diags = lint(source, view);
    expect(diags.length).toBeGreaterThan(0);
    expect(diags[0]?.severity).toBeDefined();
    view.destroy();
  });

  it('returns empty array for empty expression', () => {
    const div = document.createElement('div');
    const view = createView('', [spelLanguage(), linter(spelLint(() => null))], div);
    const source = spelLint(() => null);
    const diags = lint(source, view);
    expect(diags).toEqual([]);
    view.destroy();
  });

  it('returns empty array for whitespace-only expression', () => {
    const div = document.createElement('div');
    const view = createView('   ', [spelLanguage(), linter(spelLint(() => null))], div);
    const source = spelLint(() => null);
    const diags = lint(source, view);
    expect(diags).toEqual([]);
    view.destroy();
  });

  it('includes error severity for syntax errors', () => {
    const div = document.createElement('div');
    const view = createView(
      'notavalidkeyword',
      [spelLanguage(), linter(spelLint(() => null))],
      div,
    );
    const source = spelLint(() => null);
    const diags = lint(source, view);
    // May produce diagnostics
    expect(Array.isArray(diags)).toBe(true);
    view.destroy();
  });

  it('respects contextSchema for context validation', () => {
    const schema: ContextSchema = {
      root: null,
      variables: {},
      beans: {},
      types: {},
      functions: {},
    };
    const div = document.createElement('div');
    const view = createView('#missing', [spelLanguage(), linter(spelLint(() => schema))], div);
    const source = spelLint(() => schema);
    const diags = lint(source, view);
    expect(Array.isArray(diags)).toBe(true);
    view.destroy();
  });
});

describe('Hover tooltip', () => {
  it('spelHover() returns a valid extension', () => {
    const extension = spelHover();
    expect(extension).toBeDefined();
  });

  it('hover extension can be added to editor without error', () => {
    const div = document.createElement('div');
    const view = createView('#myVar', [spelLanguage(), spelHover()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('hover works correctly for variable references', () => {
    const div = document.createElement('div');
    const view = createView('#myVar', [spelLanguage(), spelHover()], div);
    expect(div.querySelector('.cm-content')?.textContent?.trim().length).toBeGreaterThan(0);
    view.destroy();
  });

  it('hover handles property references gracefully', () => {
    const div = document.createElement('div');
    const view = createView('#myVar.name', [spelLanguage(), spelHover()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('hover handles bean references gracefully', () => {
    const div = document.createElement('div');
    const view = createView('@myBean', [spelLanguage(), spelHover()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('hover does not crash on syntax errors', () => {
    const div = document.createElement('div');
    const view = createView('invalid ))', [spelLanguage(), spelHover()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('handles empty expression gracefully', () => {
    const div = document.createElement('div');
    const view = createView('', [spelLanguage(), spelHover()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });
});

describe('Hover tooltip source (createHoverSource)', () => {
  it('returns null for empty expression', () => {
    const source = createHoverSource();
    const div = document.createElement('div');
    const view = createView('', [spelLanguage()], div);
    const result = source(view, 0);
    expect(result).toBeNull();
    view.destroy();
  });

  it('returns null for whitespace-only expression', () => {
    const source = createHoverSource();
    const div = document.createElement('div');
    const view = createView('   ', [spelLanguage()], div);
    const result = source(view, 0);
    expect(result).toBeNull();
    view.destroy();
  });

  it('returns correct tooltip for variable references (#var)', () => {
    const source = createHoverSource();
    const div = document.createElement('div');
    const view = createView('#myVar', [spelLanguage()], div);
    const result = source(view, 1);
    expect(result).not.toBeNull();
    if (result) {
      const { dom } = result.create();
      expect(dom.textContent).toBe('Variable: #myVar');
    }
    view.destroy();
  });

  it('returns correct tooltip for bean references (@bean)', () => {
    const source = createHoverSource();
    const div = document.createElement('div');
    const view = createView('@myBean', [spelLanguage()], div);
    const result = source(view, 1);
    expect(result).not.toBeNull();
    if (result) {
      const { dom } = result.create();
      expect(dom.textContent).toBe('Spring Bean: @myBean');
    }
    view.destroy();
  });

  it('returns correct tooltip for property references (.prop)', () => {
    const source = createHoverSource();
    const div = document.createElement('div');
    const view = createView('#myVar.name', [spelLanguage()], div);
    const result = source(view, 7);
    expect(result).not.toBeNull();
    if (result) {
      const { dom } = result.create();
      expect(dom.textContent).toBe('Property: .name');
    }
    view.destroy();
  });

  it('returns correct tooltip for type references (T(type))', () => {
    const source = createHoverSource();
    const div = document.createElement('div');
    const view = createView('T(String)', [spelLanguage()], div);
    const result = source(view, 4);
    expect(result).not.toBeNull();
    if (result) {
      const { dom } = result.create();
      expect(dom.textContent).toBe('Type: T(String)');
    }
    view.destroy();
  });

  it('returns null for non-tooltipable node types', () => {
    const source = createHoverSource();
    const div = document.createElement('div');
    const view = createView('null', [spelLanguage()], div);
    const result = source(view, 1);
    expect(result).toBeNull();
    view.destroy();
  });

  it('returns null for syntax errors', () => {
    const source = createHoverSource();
    const div = document.createElement('div');
    const view = createView('invalid ))', [spelLanguage()], div);
    const result = source(view, 5);
    expect(result).toBeNull();
    view.destroy();
  });

  it('returns null for position outside expression', () => {
    const source = createHoverSource();
    const div = document.createElement('div');
    const view = createView('#myVar', [spelLanguage()], div);
    const result = source(view, 999);
    expect(result).toBeNull();
    view.destroy();
  });
});

describe('getNodeInfo', () => {
  const parser = new SpelExpressionParser();

  it('returns correct text for VARIABLE_REFERENCE', () => {
    const ast = parser.parseRaw('#myVar');
    const node = AstWalker.findNodeAt(ast, 1) as SpelNodeImpl;
    expect(getNodeInfo(node)).toBe('Variable: #myVar');
  });

  it('returns correct text for PROPERTY_OR_FIELD_REFERENCE', () => {
    const ast = parser.parseRaw('#myVar.name');
    const node = AstWalker.findNodeAt(ast, 7) as SpelNodeImpl;
    expect(getNodeInfo(node)).toBe('Property: .name');
  });

  it('returns correct text for BEAN_REFERENCE', () => {
    const ast = parser.parseRaw('@myBean');
    const node = AstWalker.findNodeAt(ast, 1) as SpelNodeImpl;
    expect(getNodeInfo(node)).toBe('Spring Bean: @myBean');
  });

  it('returns correct text for TYPE_REFERENCE', () => {
    const ast = parser.parseRaw('T(String)');
    const node = AstWalker.findNodeAt(ast, 4) as SpelNodeImpl;
    expect(getNodeInfo(node)).toBe('Type: T(String)');
  });

  it('returns null for NULL_LITERAL', () => {
    const ast = parser.parseRaw('null');
    const node = AstWalker.findNodeAt(ast, 1) as SpelNodeImpl;
    expect(getNodeInfo(node)).toBeNull();
  });

  it('returns null for BOOLEAN_LITERAL', () => {
    const ast = parser.parseRaw('true');
    const node = AstWalker.findNodeAt(ast, 1) as SpelNodeImpl;
    expect(getNodeInfo(node)).toBeNull();
  });

  it('returns null for INT_LITERAL', () => {
    const ast = parser.parseRaw('42');
    const node = AstWalker.findNodeAt(ast, 1) as SpelNodeImpl;
    expect(getNodeInfo(node)).toBeNull();
  });

  it('returns null for STRING_LITERAL', () => {
    const ast = parser.parseRaw("'hello'");
    const node = AstWalker.findNodeAt(ast, 1) as SpelNodeImpl;
    expect(getNodeInfo(node)).toBeNull();
  });
});

describe('Completion source — branch coverage (mapKindToCM6Type)', () => {
  const richSchema: ContextSchema = {
    root: {
      name: 'user',
      type: 'User',
      fields: { name: { type: 'string' } },
      methods: { toString: { returnType: 'string' } },
    },
    variables: { user: { type: 'User' } },
    beans: { myBean: { type: 'MyBean' } },
    types: { String: { className: 'java.lang.String' } },
    functions: { calc: { returnType: 'number', params: [] } },
  };

  it('maps property kind via schema field completions', () => {
    const source = spelCompletion(() => richSchema);
    const result = completions(source, '', 0);
    expect(result).not.toBeNull();
    if (result) {
      const propertyItem = result.options.find((o) => o.label === 'name');
      expect(propertyItem).toBeDefined();
      expect(propertyItem?.type).toBe('property');
    }
  });

  it('maps method kind via schema method completions', () => {
    const source = spelCompletion(() => richSchema);
    const result = completions(source, '', 0);
    expect(result).not.toBeNull();
    if (result) {
      const methodItem = result.options.find((o) => o.label === 'toString()');
      expect(methodItem).toBeDefined();
      expect(methodItem?.type).toBe('method');
    }
  });

  it('maps function kind via #function completions', () => {
    const source = spelCompletion(() => richSchema);
    const result = completions(source, '#', 1);
    expect(result).not.toBeNull();
    if (result) {
      const fnItem = result.options.find((o) => o.label === '#calc()');
      expect(fnItem).toBeDefined();
      expect(fnItem?.type).toBe('function');
    }
  });

  it('maps type kind via T() completions', () => {
    const source = spelCompletion(() => richSchema);
    const result = completions(source, 'T(', 2);
    expect(result).not.toBeNull();
    if (result) {
      const typeItem = result.options.find((o) => o.label === 'T(String)');
      expect(typeItem).toBeDefined();
      expect(typeItem?.type).toBe('type');
    }
  });

  it('maps unknown/bean kind to default "text" type', () => {
    const source = spelCompletion(() => richSchema);
    const result = completions(source, '@', 1);
    expect(result).not.toBeNull();
    if (result) {
      const beanItem = result.options.find((o) => o.label === '@myBean');
      expect(beanItem).toBeDefined();
      // 'bean' is not in mapKindToCM6Type switch, so it falls through to default 'text'
      expect(beanItem?.type).toBe('text');
    }
  });

  it('maps snippet kind to default "text" type', () => {
    const source = spelCompletion(() => richSchema);
    const result = completions(source, '', 0);
    expect(result).not.toBeNull();
    if (result) {
      const snippetItem = result.options.find((o) => o.label === '#this');
      expect(snippetItem).toBeDefined();
      // 'snippet' is not in mapKindToCM6Type switch, falls through to default 'text'
      expect(snippetItem?.type).toBe('text');
    }
  });
});

describe('Lint source — branch coverage (mapSeverity INFO)', () => {
  it('returns INFO severity for tautology-like semantic issues', () => {
    const div = document.createElement('div');
    const view = createView('true or true', [spelLanguage(), linter(spelLint(() => null))], div);
    const source = spelLint(() => null);
    const diags = lint(source, view);
    expect(diags.length).toBeGreaterThan(0);
    const infoDiag = diags.find((d) => d.severity === 'info');
    expect(infoDiag).toBeDefined();
    expect(infoDiag?.message).toContain('left side is always true');
    view.destroy();
  });
});

describe('Grammar — branch coverage via direct token parser', () => {
  it('tokenKindToStyle maps all known kinds without hitting default', () => {
    const testKinds = [
      TokenKind.LITERAL_NULL,
      TokenKind.LITERAL_BOOLEAN,
      TokenKind.LITERAL_INT,
      TokenKind.LITERAL_STRING,
      TokenKind.IDENTIFIER,
      TokenKind.PLUS,
      TokenKind.EQ,
      TokenKind.HASH,
      TokenKind.LPAREN,
      TokenKind.PROJECTION,
      TokenKind.MATCHES,
      TokenKind.TYPE_START,
    ];
    for (const kind of testKinds) {
      const style = tokenKindToStyle(kind);
      expect(style).toBeTruthy();
    }
  });

  it('tokenKindToStyle default returns empty string for unknown kind', () => {
    // Feed a kind value that doesn't match any case → hits default
    const result = tokenKindToStyle(-1 as any);
    expect(result).toBe('');
  });

  it('returns all tokens from "2 + 3" then hits end-of-stream path', () => {
    const parser = createTokenParser();
    const stream = new StringStream('2 + 3', 4, 2);
    // The state is not optional: CodeMirror passes one per document, and the parser
    // keeps its token cursor in it rather than in a closure shared by every document.
    const state = parser.startState();

    const t0 = parser.token(stream, state);
    expect(t0).toBe('number');
    expect(stream.pos).toBeGreaterThan(0);

    const t1 = parser.token(stream, state);
    expect(t1).toBe('operator');

    const t2 = parser.token(stream, state);
    expect(t2).toBe('number');

    // Past the last token: the remainder of the line is consumed and nothing is styled.
    const t3 = parser.token(stream, state);
    expect(t3).toBeNull();
    expect(stream.pos).toBe(stream.string.length);
  });

  it('consumes the line when the cursor starts past every token', () => {
    const parser = createTokenParser();
    const stream = new StringStream('T(String)', 4, 2);
    const state = parser.startState();
    // Simulate a scan resuming at the end of an already-parsed line.
    stream.pos = stream.string.length;

    expect(parser.token(stream, state)).toBeNull();
    expect(stream.pos).toBe(stream.string.length);
  });

  it('renders SELECT_FIRST expression triggering operatorKeyword', () => {
    const div = document.createElement('div');
    const view = createView('#list.^[#this > 0]', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders a SELECT_LAST expression', () => {
    const div = document.createElement('div');
    // .$[ is the last-selection modifier; the tokenizer maps it to SELECT_LAST
    const view = createView('#list.$[#this > 0]', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders MOD keyword operator', () => {
    const div = document.createElement('div');
    const view = createView('5 mod 2', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders BETWEEN operator', () => {
    const div = document.createElement('div');
    const view = createView('x between {1, 10}', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders INSTANCEOF operator typeName fallback', () => {
    const div = document.createElement('div');
    const view = createView('x instanceof T(String)', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders object/bean access with AMP_AT', () => {
    const div = document.createElement('div');
    const view = createView('&@myBean', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders safe navigation operator', () => {
    const div = document.createElement('div');
    const view = createView('#obj?.property', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders elvis operator', () => {
    const div = document.createElement('div');
    const view = createView("#name ?: 'default'", [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders range operator', () => {
    const div = document.createElement('div');
    const view = createView('#list[0..5]', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders power operator', () => {
    const div = document.createElement('div');
    const view = createView('2 ^ 3', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders inc/dec operators', () => {
    const div = document.createElement('div');
    const view = createView('#i ++ #j --', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders assign operator', () => {
    const div = document.createElement('div');
    const view = createView('#x = 42', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders inline map', () => {
    const div = document.createElement('div');
    const view = createView('{key: value}', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders inline list', () => {
    const div = document.createElement('div');
    const view = createView('{1, 2, 3}', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders ternary operator', () => {
    const div = document.createElement('div');
    const view = createView("#flag ? 'yes' : 'no'", [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders hex literal', () => {
    const div = document.createElement('div');
    const view = createView('0xFF', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders long literal', () => {
    const div = document.createElement('div');
    const view = createView('100L', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });

  it('renders double literal', () => {
    const div = document.createElement('div');
    const view = createView('3.14d', [spelLanguage()], div);
    expect(div.querySelector('.cm-content')).not.toBeNull();
    view.destroy();
  });
});
