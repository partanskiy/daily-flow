# Changelog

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
