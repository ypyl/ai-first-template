---
name: change-explore
description: Explore a problem, options, or scope before an OpenSpec change is proposed, especially for L2 and L3 work or a request too big to route. Use when the user wants to think through an idea, compare approaches, or decide on a split; writes no artifacts and no code.
---

# Explore a change

`AGENTS.md` owns routing, levels, and the loop. This skill is the thinking step
before `change-propose`; it writes nothing in the repository.

Use it when:

- the change is L2 or L3, where explore is required before propose
- the size or split of the work is unclear
- the user wants options before committing to a plan

## Method

1. Read the relevant code, `openspec/specs/`, `adr/`, `ARCHITECTURE.md` when it
   exists, and the active changes. When the OpenSpec CLI is installed,
   `openspec list --json` and `openspec list --specs` are quick inventories;
   without it, read the folders directly.
2. State the outcome the user wants, the constraints you found, and the unknowns
   that would change the plan. Ask only the questions that change scope.
3. When a decision is open, offer two or three options with a one-line tradeoff
   and a recommendation. For L2 and L3, name what the ADR would decide.
4. Run `change-level` when the request is clear enough to route: level, single
   change or goal, and the children you expect.
5. Stop. Do not create a change folder, write an ADR, or edit code. The next
   step is `change-propose`, started by the human.

A short message is a complete result. There is no required artifact.
