# Daily Flow

Daily Flow moves physical Markdown tasks between daily notes and a backlog, and materializes scheduled routines when they become due. Everything stays in ordinary Markdown; the plugin does not use a database, network service, or telemetry.

## Features

- Move the task under the cursor to tomorrow or back to the backlog.
- Select several unfinished tasks and move them to tomorrow.
- Pick tasks from the backlog for the active daily note.
- Materialize weekly, monthly, and completion-relative routines.
- Preserve task continuation lines when moving a task.
- Mark forwarded tasks with the custom `[>]` status and a link to their destination.
- Work in source, live preview, and reading modes.
- Run on desktop and mobile.

## Expected note format

Daily-note filenames must begin with `YYYY.MM.DD`. Text after the date is allowed, so the default generated name is `YYYY.MM.DD WEEKDAY.md`.

Tasks live in `todo` callouts whose titles match the configured task groups:

```markdown
> [!todo]+ Рабочее
> - [ ] Подготовить отчёт

> [!todo]+ Личное
> - [ ] Позвонить врачу
```

The defaults match the vault for which Daily Flow was originally created:

| Setting | Default |
| --- | --- |
| Daily notes folder | `Ежедневки` |
| Daily-note template | `98_Templates/Ежедневка.md` |
| Backlog note | `Бэклог.md` |
| Routines note | `Рутины.md` |
| Task groups | `Рабочее`, `Личное`, `Покупки` |
| Weekday labels | `ВСК`, `ПН`, `ВТ`, `СР`, `ЧТ`, `ПТ`, `СБ` |

All paths, groups, and weekday labels can be changed under **Settings → Daily Flow**.

## Routines

The configured routines note contains a fenced JSON array. Each rule needs a unique `id`, task `text`, a configured `group`, and a `schedule`.

```json
[
  {
    "id": "vacuum",
    "text": "Пропылесосить",
    "group": "Личное",
    "schedule": {
      "type": "weekdays",
      "days": [6],
      "from": "2026-08-08"
    }
  },
  {
    "id": "toothbrush",
    "text": "Поменять зубную щётку",
    "group": "Личное",
    "schedule": {
      "type": "months",
      "months": [1, 5, 9],
      "day": 1,
      "from": "2026-09-01"
    }
  },
  {
    "id": "nails",
    "text": "Постричь ногти",
    "group": "Личное",
    "schedule": {
      "type": "after-completion",
      "days": 10,
      "first": "2026-08-18"
    }
  }
]
```

Weekday numbers follow Moment's convention: Sunday is `0`, Monday is `1`, and Saturday is `6`. An `after-completion` schedule accepts `days` or `years`; its next occurrence is calculated from the latest completed task, or from `first` when no completion exists.

## Commands

- **Взять задачи из бэклога**
- **Перенести задачу под курсором на завтра**
- **Выбрать незавершённые задачи для переноса на завтра**
- **Убрать задачу под курсором в бэклог**
- **Добавить положенные рутины в эту ежедневку**

The first command is also available from the ribbon. Daily Flow automatically materializes routines when today's daily note opens.

## Installation

Once Daily Flow is available in the Obsidian Community directory:

1. Open **Settings → Community plugins → Browse**.
2. Search for **Daily Flow**.
3. Select **Install**, then **Enable**.

For manual testing, copy `main.js`, `manifest.json`, and `styles.css` into:

```text
<vault>/.obsidian/plugins/daily-flow/
```

Then reload Obsidian and enable Daily Flow under Community plugins.

## Development

Requirements: Node.js 18 or newer and npm.

```bash
npm install
npm run dev
npm run check
npm run build
```

`npm run build` creates the production `main.js` release artifact. Public releases use the SemVer-compatible calendar format `YY.M.PATCH`, where the patch counter starts at `0` each month. Months `1` through `9` are not zero-padded because SemVer forbids leading zeroes. Releases are tagged with the exact version from `manifest.json`, without a `v` prefix.

## Privacy

Daily Flow only reads and writes files inside the current vault through the Obsidian API. It makes no network requests, collects no telemetry, and requires no account.

## License

[MIT](LICENSE)
