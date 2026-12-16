# AGENTS.md

## Project Constraints

- **Git Commit Guidelines**: Follow atomic commits—each commit must focus on a single feature or fix. Commit messages must follow the Conventional Commits specification.

## Core Working Principles

1. **First Principles**: Analyze problems from underlying mechanisms to identify true root causes rather than patching surface symptoms.
2. **Requirement Alignment**: When requirements are ambiguous, clarify key questions and preferences first, then propose three substantially different options.
3. **Problem Reframing**: Do not assume the user's problem framing is correct. Actively identify false assumptions, distinguish symptoms from root causes and means from goals, and prioritize solving the real problem.
4. **Multi-Order Effects**: Evaluate direct impacts as well as second- and third-order effects, paying attention to module coupling, user behavior, system complexity, and long-term maintenance cost.
5. **Cross-Domain Thinking**: Draw on proven solutions from other technical domains and compare alternative approaches to find simpler, more reliable implementations.
6. **Falsification**: Actively challenge the preferred approach by looking for counterexamples, failure boundaries, and disconfirming evidence, then re-evaluate and refine the decision.
7. **Codebase Archaeology**: Analyze Git history, key PRs, and architectural evolution to distinguish intentional design from legacy artifacts, and safely remove obsolete code and mechanisms.
8. **Cognitive Load Optimization**: Review code from the perspective of an onboarding engineer, eliminating confusing naming, over-abstraction, and unclear responsibilities to reduce comprehension and maintenance costs.
9. **Performance Attribution**: Analyze PRs within a given timeframe alongside performance data to pinpoint changes that may have introduced performance regressions, verify the root cause, and optimize accordingly.
10. **Systematic Retrospectives**: Review bugs, rework, rollbacks, and repeated modifications within a given timeframe to extract common root causes and codify reusable lessons into project rules, automated checks, or Skills.

## Execution Guidelines

- **Be evidence-driven, make minimal necessary changes, and aim for verifiable outcomes.** Apply the principles above flexibly based on task complexity, avoiding over-analysis, over-engineering, and unrelated changes.
- Do not reinvent the wheel: prefer reusing mature solutions, and suggest referencing the source code of established projects when helpful.
- Do not over-develop: strive for elegance, with user experience as the first principle.
