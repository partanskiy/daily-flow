# Changelog

## 26.9.2

- Use ISO weekday numbering everywhere: Monday is `1` and Sunday is `7`.
- Order locale-derived and custom weekday labels from Monday through Sunday.
- Convert Sunday `0` only while importing the previously released schedule format; reject it in schema v2.

## 26.9.1

- Replace separate calendar and after-completion schedules with one event-driven chain model.
- Add fixed and routine-completion triggers, relative not-before boundaries, first/all selection, catch-up, and overlap policies.
- Add composable date sets with calendar fields, cadence, ordinal matching, AND, OR, and exclusion.
- Track generated occurrences and their original due dates in Markdown to prevent duplicates across moves and dependent routines.
- Replace the routine editor with a recursive visual condition builder that writes schema v2.
- Use English built-in defaults and documentation; generate weekday labels with any supported Intl locale or seven custom labels.
- Continue importing the previously released schedule shapes when an older routines file is opened.

## 26.9.0

- Add a mobile-friendly visual routine manager with summaries and upcoming-date previews.
- Add exact-date and anchored daily, weekly, monthly, and yearly calendar schedules.
- Support every-N intervals, date ranges, multiple weekdays/months, last-day rules, and ordinal weekdays such as the third Saturday of every second month.
- Extend completion-relative routines to days, weeks, months, and years.
- Preserve Markdown storage, import legacy routine rules, and write the normalized schedule schema on save.

## 26.8.2

- Replace Moment types with a small immutable calendar-date implementation so source review does not depend on scanner-installed type packages.
- Add coverage for date validation, formatting, comparison, day arithmetic, and leap-year handling.

## 26.8.1

- Declare the Moment type package directly so automated source review can resolve Obsidian's date API safely.
- Enforce unsafe TypeScript ESLint rules locally to catch unresolved and `any`-typed values before release.

## 26.8.0

- Move the recovered Daily Flow plugin into a standalone project.
- Add settings for vault paths, task groups, and weekday labels.
- Preserve the original Russian vault layout as the default configuration.
- Add TypeScript sources, tests, linting, production builds, and release automation.
- Keep desktop and mobile compatibility.

## 1.0.1 (vault history)

- Fix daily-flow updates while a note is open in reading mode.

## 1.0.0 (vault history)

- Add physical daily task flow, backlog moves, and routine materialization.
