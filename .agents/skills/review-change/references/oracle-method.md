# The Oracle Method

An oracle is a test that checks a stated rule against real code over generated
inputs, using an independent model for the expected answer.

Use this method when behavior is easier to state as a rule than to enumerate by
hand: parsers, serializers, state machines, caches, queues, ordering, retries,
timeouts, normalization, round trips, and defects that keep returning. Skip it
for copy, layout, wiring, and one-line branches where a single example test
already proves the behavior.

Use the project's own test runner and language. Do not add a test framework or
property-testing package for this method. A short seeded generator and a
shrinker are enough when the language has no library.

## 1. State the law and its authority

Write each law as one sentence: "For every <domain>, <promise>." Quote the
document, spec, ADR, comment, or human decision that states it, with its path.
Production output is evidence, not authority. If nothing states the rule, it is
a design question for the human, not a law to copy from the code.

Include the domain edges: empty, zero, one item, the last item, capacity, and
odd input.

## 2. Probe the real behavior

Call the real code from a small scratch script with chosen inputs and print what
happens. Keep the probe and its output. Every finding needs a probe. Look for
constraints that always hold, how state changes over a sequence of calls,
boundaries, and places where the docs, code, and tests disagree.

## 3. Write an independent model

Compute the expected answer the simple way from the law, without calling the
implementation under test. If the model would only repeat the implementation,
the law is too close to the code: find the public promise the code serves.

## 4. Generate histories and shrink failures

Vary the inputs the law talks about and, for stateful behavior, vary sequences
of calls. Use a fixed seed so a failure repeats. Add hand-written cases for the
domain edges from step 1. When a generated case fails, remove parts of it while
it still fails, so the report shows the smallest case.

Put the test in the project's existing test suite and name it after the
behavior.

## 5. Check for gaps when it is cheap

A passing test only proves what it checks. To see what it misses, make small
deliberate changes to a copy of the production code (an operator, a boundary,
a returned value, a removed branch) and run the tests. A change the tests do not
notice is a gap: behavior no law holds yet. Close it with a law and a history,
or take it to the human as a design question.

This step is optional and does not belong in every change or in the default
verify command. Use tooling the project already has. Do not add a mutation
package for it.

## 6. Fix after the failing law

When a bug is confirmed, add the law and the case that fails first. Present the
failing run, make the smallest fix, and rerun until it passes. Never weaken the
law or delete the generated case to make the fix pass. If the law was wrong,
correct its authority with the human.
