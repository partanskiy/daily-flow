# Daily Flow

Daily Flow moves physical Markdown tasks between daily notes and a backlog, and materializes scheduled routines when they become due. Everything stays in ordinary Markdown; the plugin does not use a database, network service, or telemetry.

## Features

- Move the task under the cursor to tomorrow or back to the backlog.
- Select several unfinished tasks and move them to tomorrow.
- Pick tasks from the backlog for the active daily note.
- Build one-off, daily, weekly, monthly, yearly, and completion-relative routines.
- Manage routines in a visual editor with a live schedule summary and upcoming-date preview.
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

Run **Управлять рутинами** from the command palette or use **Settings → Daily Flow → Файл рутин → Управлять**. The editor is designed for desktop and mobile and supports:

- exact one-off dates;
- every N calendar days;
- every N Monday-based weeks on one or more weekdays;
- every N months on selected dates, the last date, or an ordinal weekday such as the third Saturday;
- every N years in selected months, with the same within-month selectors;
- every N days, weeks, months, or years after the latest completion;
- start and optional end dates, enable/disable, duplicate, delete, and a preview of upcoming dates.

Calendar schedules stay anchored to their start date and do not move when a task is completed. They can create the next scheduled instance even when an older one is still open. Completion-relative schedules do the opposite: the next interval starts on the completion date, and no additional instance is created while the current one remains open.

The configured routines note remains ordinary Markdown with a fenced JSON array. The visual editor is the normal way to change it; **Открыть JSON** is available for advanced edits. Each rule needs a stable unique `id`, task `text`, a configured `group`, an `enabled` flag, and a `schedule`.

For example, the third Saturday of every second month from September 2026 is:

```json
[
  {
    "id": "vacuum",
    "text": "Пропылесосить",
    "group": "Личное",
    "enabled": true,
    "schedule": {
      "type": "calendar",
      "unit": "month",
      "every": 2,
      "from": "2026-09-01",
      "ordinalWeekdays": [{ "ordinal": 3, "weekday": 6 }]
    }
  }
]
```

Schedule shapes:

| Purpose | Shape |
| --- | --- |
| Exact dates | `{"type":"dates","dates":["2026-09-01","2026-12-31"]}` |
| Every N days | `{"type":"calendar","unit":"day","every":3,"from":"2026-09-01"}` |
| Selected weekdays every N weeks | Add `"weekdays":[1,4]` to a `week` calendar schedule |
| Dates in every N months | Add `"monthDays":[1,15,-1]` to a `month` calendar schedule; `-1` means the last date |
| Ordinal weekdays | Add `"ordinalWeekdays":[{"ordinal":3,"weekday":6}]`; `ordinal: -1` means the last weekday occurrence |
| Selected months every N years | Add `"months":[1,5,9]` plus month selectors to a `year` calendar schedule |
| After completion | `{"type":"after-completion","unit":"month","every":2,"first":"2026-09-01"}` |

Calendar schedules may include `until`. Weekday numbers use Sunday `0` through Saturday `6`. Month numbers use January `1` through December `12`. Month and year arithmetic clamps nonexistent dates, so one month after January 31 is February 28 (or 29 in a leap year).

## Commands

- **Взять задачи из бэклога**
- **Перенести задачу под курсором на завтра**
- **Выбрать незавершённые задачи для переноса на завтра**
- **Убрать задачу под курсором в бэклог**
- **Добавить положенные рутины в эту ежедневку**
- **Управлять рутинами**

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
