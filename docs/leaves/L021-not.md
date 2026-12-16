# L021-not

Negation: `not expr`, undefined as true.

- Parse: the `not` token is followed by one plain expression literal, read
  as the parser core reads one (term, `k, v in xs` comma form, then `=` or
  `:=` and a second term), with `negated` set. `with` modifiers after it are
  the core's and apply to the negated literal as a whole. `not { … }` and
  `not (…)` as a body or group are L037-logic-ops'; without that module
  enabling them, a `{` or `(` after `not` keeps its plain reading as a
  negated set, object, or parenthesised term. An assignment under `not` is
  read as one and refused by the locals stage.
- Evaluate: the negated literal holds exactly when the inner literal holds
  under no environment — undefined, `false`, and a non-strict builtin
  failure all count — and yields the outer environment unchanged, once.
  Inner bindings never escape; the inner iterator is closed at its first
  environment. Strict mode rethrows a builtin failure; conflict and
  recursion errors always propagate. A negated `And`/`Or` is answered by
  L037-logic-ops.
- Safety reordering and unbound-variable errors for negated literals are
  L031-safety's; declared-local scope is L012-assign's.
