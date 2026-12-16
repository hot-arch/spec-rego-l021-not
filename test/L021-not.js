// Self-test for L021-not (src/lang/not.js) without the rest of spec-rego:
// the leaf file is copied into a scratch tree whose core/parser modules are
// small stand-ins with the interfaces DESIGN.md fixes, then exercised
// through the entries it registers. Run: node --test test/L021-not.js

import assert from 'node:assert/strict';

import { cpSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';

import { tmpdir } from 'node:os';

import { dirname, join } from 'node:path';

import test from 'node:test';

import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const root = mkdtempSync(join(tmpdir(), 'spec-rego-not-'));

for (const dir of ['src/lang', 'src/core', 'src/parser']) mkdirSync(join(root, dir), { recursive: true });

cpSync(join(here, '../src/lang/not.js'), join(root, 'src/lang/not.js'));

writeFileSync(join(root, 'src/core/errors.js'), `
export const CODES = { evalType: 'eval_type_error', evalBuiltin: 'eval_builtin_error', evalConflict: 'eval_conflict_error' };
`);

writeFileSync(join(root, 'src/core/registry.js'), `
export const syntax = new Map();
export const nodes = new Map();
export const defineSyntax = (table, key, fn) => syntax.set(table + ':' + key, fn);
export const defineNode = (kind, fn) => nodes.set(kind, fn);
`);

writeFileSync(join(root, 'src/core/eval.js'), `
export const intercepts = new Map();
export const intercept = (table, kind, run) => intercepts.set(table + ':' + kind, run);
let inner = () => [];
export const setInner = (fn) => { inner = fn; };
export const evalLiteral = (literal, env) => inner(literal, env);
`);

writeFileSync(join(root, 'src/core/syntax.js'), `
export const ASSIGN = 'assign';
export const UNIFY = 'eq';
`);

writeFileSync(join(root, 'src/parser/expr.js'), `
export const tryCommaIn = (p, term) => term;
export const makeBuiltinRef = (name) => ({ kind: 'Ref', text: name, head: { kind: 'Var', name, text: name }, path: [] });
`);

const registry = await import(pathToFileURL(join(root, 'src/core/registry.js')).href);

const coreEval = await import(pathToFileURL(join(root, 'src/core/eval.js')).href);

await import(pathToFileURL(join(root, 'src/lang/not.js')).href);

const parseNot = registry.syntax.get('literal:not');

const interceptNot = coreEval.intercepts.get('literal:Not');

assert.equal(typeof parseNot, 'function', 'registers the not literal syntax');

assert.equal(typeof registry.nodes.get('Not'), 'function', 'registers the Not node');

assert.equal(typeof interceptNot, 'function', 'intercepts negated literals');

// A parser stand-in: parseTerm hands back the queued terms, at/accept/next
// walk the queued operator tokens.
function fakeParser(terms, ops = []) {

  const queue = [...terms];

  const tokens = [...ops];

  return {

    parseTerm: () => queue.shift(),

    at: (key) => tokens[0] === key,

    next: () => ({ value: tokens.shift() }),

    text: () => 'not …',

  };

}

const scalar = (value) => ({ kind: 'Scalar', value, text: String(value) });

const envOf = (strict = false) => ({ ctx: { strict, builtinErrors: [] }, bindings: new Map() });

const negated = (term) => ({ kind: 'Expr', text: 'not …', term, negated: true, with: [] });

test('parses `not true = false` as a negated eq call', () => {

  const lit = parseNot(fakeParser([scalar(true), scalar(false)], ['=']), { value: 'not' });

  assert.equal(lit.kind, 'Expr');

  assert.equal(lit.negated, true);

  assert.deepEqual(lit.with, []);

  assert.equal(lit.term.kind, 'Call');

  assert.equal(lit.term.fn.head.name, 'eq');

  assert.equal(lit.term.infix, '=');

  assert.deepEqual(lit.term.args.map((a) => a.value), [true, false]);

});

test('parses `not x := 1` as a negated assign call (locals stage refuses it)', () => {

  const x = { kind: 'Var', name: 'x', text: 'x' };

  const lit = parseNot(fakeParser([x, scalar(1)], [':=']), { value: 'not' });

  assert.equal(lit.term.fn.head.name, 'assign');

  assert.equal(lit.negated, true);

});

test('parses a plain negated ref term', () => {

  const ref = { kind: 'Ref', text: 'data.a', head: { kind: 'Var', name: 'data', text: 'data' }, path: [scalar('a')] };

  const lit = parseNot(fakeParser([ref]), { value: 'not' });

  assert.equal(lit.term, ref);

  assert.equal(lit.negated, true);

});

test('holds, yielding the outer env once, when the inner literal is undefined', () => {

  coreEval.setInner((literal) => {

    assert.equal(literal.negated, false, 'negation is stripped for the inner literal');

    return [];

  });

  const env = envOf();

  assert.deepEqual([...interceptNot(negated(scalar(false)), env, () => assert.fail('no next'))], [env]);

});

test('does not hold when the inner literal holds, and stops at its first env', () => {

  let closed = false;

  coreEval.setInner(function* inner(env) {

    try {

      yield { ...env, extra: 1 };

      yield { ...env, extra: 2 };

    } finally {

      closed = true;

    }

  });

  const env = envOf();

  assert.deepEqual([...interceptNot(negated(scalar(true)), env, () => assert.fail('no next'))], []);

  assert.equal(closed, true, 'inner iterator is closed early');

});

test('a builtin failure inside leaves the negation holding and is recorded once', () => {

  const err = Object.assign(new Error('div: divide by zero'), { code: 'eval_builtin_error' });

  coreEval.setInner(() => { throw err; });

  const env = envOf(false);

  assert.deepEqual([...interceptNot(negated(scalar(true)), env, () => assert.fail('no next'))], [env]);

  assert.deepEqual(env.ctx.builtinErrors, [err]);

});

test('an already-recorded builtin failure is not recorded twice', () => {

  const err = Object.assign(new Error('count: operand 1 must be one of {array, object, set, string} but got number'), { code: 'eval_type_error' });

  const env = envOf(false);

  env.ctx.builtinErrors.push(err);

  coreEval.setInner(() => { throw err; });

  assert.deepEqual([...interceptNot(negated(scalar(true)), env, () => assert.fail('no next'))], [env]);

  assert.deepEqual(env.ctx.builtinErrors, [err]);

});

test('strict mode rethrows a builtin failure inside the negation', () => {

  const err = Object.assign(new Error('div: divide by zero'), { code: 'eval_builtin_error' });

  coreEval.setInner(() => { throw err; });

  assert.throws(() => [...interceptNot(negated(scalar(true)), envOf(true), () => [])], (e) => e === err);

});

test('a conflict error inside propagates in both modes', () => {

  const err = Object.assign(new Error('object keys must be unique'), { code: 'eval_conflict_error' });

  coreEval.setInner(() => { throw err; });

  for (const strict of [false, true]) {

    assert.throws(() => [...interceptNot(negated(scalar(true)), envOf(strict), () => [])], (e) => e === err);

  }

});

test('a negated And/Or is left to the next evaluator (L037-logic-ops)', () => {

  const env = envOf();

  for (const kind of ['And', 'Or']) {

    const node = { kind, left: [], right: [], negated: true, with: [] };

    assert.deepEqual([...interceptNot(node, env, () => [env])], [env]);

  }

});
