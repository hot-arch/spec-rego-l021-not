// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves" and
// "Evaluation"). A negated literal holds exactly when the literal under it
// holds under no environment: undefined, `false` and (outside strict mode) a
// builtin failure all leave the inner literal without an environment, so the
// negation holds. It yields the environment around it, unchanged and once:
// nothing the inner literal bound is visible after it, however many ways it
// could have held.
//
// The parser core hands this leaf the `not` token; what follows is one plain
// expression literal, read as the core reads one (a term, the `k, v in xs`
// comma form, then `=` or `:=` and a second term), with `negated` set. A
// `with` after it is the core's, and applies to the negated literal as a
// whole. `not { … }` and `not (…)` as a body or group belong to
// L037-logic-ops, which dispatches those forms before this entry point in a
// module that enables them and answers a negated `And`/`Or` itself; where it
// does not, a `{` or `(` after `not` keeps its plain reading as a negated
// set, object or parenthesised term, which the plain reading below gives it.
// An assignment under `not` is read as one, and the locals stage refuses it
// (`cannot assign vars inside negated expression`), as OPA does.
//
// The core evaluator answers a negated literal itself, wrongly for a call and
// for `false`, so this leaf's evaluator stands in front of it
// (core/eval.js intercept), as the other landed leaves do. The safety stage
// (L031) already reorders around a negated literal and refuses its unbound
// variables, so nothing here reorders or binds.

import { CODES } from '../core/errors.js';

import { evalLiteral, intercept } from '../core/eval.js';

import { defineNode, defineSyntax } from '../core/registry.js';

import { ASSIGN, UNIFY } from '../core/syntax.js';

import { makeBuiltinRef, tryCommaIn } from '../parser/expr.js';

// ---- parsing ----

/** The negated literal at the `not` token the parser core has consumed. */

function parseNot(p, token) {

  const left = tryCommaIn(p, p.parseTerm(0));

  let term = left;

  if (p.at('=') || p.at(':=')) {

    const op = p.next();

    const name = op.value === ':=' ? ASSIGN : UNIFY;

    term = {

      kind: 'Call',

      text: p.text(token),

      fn: makeBuiltinRef(name),

      args: [left, p.parseTerm(0)],

      target: null,

      infix: op.value,

    };

  }

  return { kind: 'Expr', text: p.text(token), term, negated: true, with: [] };

}

defineSyntax('literal', 'not', parseNot);

// ---- evaluation ----

const isBuiltinError = (err) => err?.code === CODES.evalType || err?.code === CODES.evalBuiltin;

/** Whether the literal under the negation holds under some environment. */

function innerHolds(literal, env) {

  const inner = { ...literal, negated: false };

  let it = null;

  try {

    it = evalLiteral(inner, env)[Symbol.iterator]();

    return !it.next().done;

  } catch (err) {

    // A builtin's failure leaves the inner literal undefined, as it leaves a
    // call undefined, so the negation holds; strict, it stops the query. The
    // call that failed may already have set the error aside, so it is
    // recorded here only when it has not been. Every other error — a rule
    // conflict, recursion — is OPA's answer and stops the query either way.

    if (!isBuiltinError(err) || env.ctx.strict) throw err;

    const errors = env.ctx.builtinErrors;

    if (errors[errors.length - 1] !== err) errors.push(err);

    return false;

  } finally {

    it?.return?.();

  }

}

/** The environments under which a negated literal holds: `env` itself, once, when the inner literal does not. */

function* evalNot(literal, env) {

  if (!innerHolds(literal, env)) yield env;

}

defineNode('Not', evalNot);

// A negated group or body is an `And`/`Or` with `negated` set, and
// L037-logic-ops answers it; a plain negated expression is this leaf's.

intercept('literal', 'Not', (literal, env, next) => (

  literal.kind === 'And' || literal.kind === 'Or' ? next() : evalNot(literal, env)

));
