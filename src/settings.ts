import {
  App,
  Plugin,
  PluginSettingTab,
  Setting,
} from "obsidian";
import type { SettingDefinitionItem } from "obsidian";

import type { DailyFlowSettings } from "./settings-model";

export interface DailyFlowSettingsHost extends Plugin {
  settings: DailyFlowSettings;
  updateSettings(patch: Partial<DailyFlowSettings>): Promise<void>;
  openRoutineManager(): void;
}

const parseList = (value: string): string[] => value
  .split(/[,\n]/)
  .map((item) => item.trim())
  .filter(Boolean);

export class DailyFlowSettingTab extends PluginSettingTab {
  private readonly host: DailyFlowSettingsHost;

  constructor(app: App, plugin: DailyFlowSettingsHost) {
    super(app, plugin);
    this.host = plugin;
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        name: "Папка ежедневок",
        desc: "Путь от корня хранилища без начального слеша.",
        control: {
          type: "text",
          key: "dailyFolder",
          placeholder: "Ежедневки",
          validate: (value) => value.trim() ? undefined : "Укажите папку.",
        },
      },
      {
        name: "Шаблон ежедневки",
        desc: "Используется при создании следующего дня. Если файла нет, создаётся встроенный шаблон.",
        control: {
          type: "text",
          key: "dailyTemplatePath",
          placeholder: "98_Templates/Ежедневка.md",
          validate: (value) => value.trim() ? undefined : "Укажите путь к шаблону.",
        },
      },
      {
        name: "Файл бэклога",
        desc: "Путь к заметке с задачами без назначенного дня.",
        control: {
          type: "text",
          key: "backlogPath",
          placeholder: "Бэклог.md",
          validate: (value) => value.trim() ? undefined : "Укажите путь к бэклогу.",
        },
      },
      {
        name: "Файл рутин",
        desc: "Путь к заметке с правилами рутин. Для изменений используй визуальный редактор.",
        control: {
          type: "text",
          key: "routinesPath",
          placeholder: "Рутины.md",
          validate: (value) => value.trim() ? undefined : "Укажите путь к рутинам.",
        },
      },
      {
        name: "Группы задач",
        desc: "Названия todo-callout через запятую; порядок используется в ежедневках и окнах выбора.",
        control: {
          type: "text",
          key: "groups",
          placeholder: "Рабочее, Личное, Покупки",
          validate: (value) => parseList(value).length > 0
            ? undefined
            : "Укажите хотя бы одну группу.",
        },
      },
      {
        name: "Названия дней недели",
        desc: "Ровно семь значений через запятую, начиная с воскресенья.",
        control: {
          type: "text",
          key: "weekdayLabels",
          placeholder: "ВСК, ПН, ВТ, СР, ЧТ, ПТ, СБ",
          validate: (value) => parseList(value).length === 7
            ? undefined
            : "Укажите семь названий.",
        },
      },
    ];
  }

  getControlValue(key: string): unknown {
    if (key === "groups" || key === "weekdayLabels") {
      return this.host.settings[key].join(", ");
    }
    if (key in this.host.settings) {
      return this.host.settings[key as keyof DailyFlowSettings];
    }
    return undefined;
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    if (typeof value !== "string") return;
    if (key === "groups" || key === "weekdayLabels") {
      await this.host.updateSettings({ [key]: parseList(value) });
      return;
    }
    if (
      key === "dailyFolder"
      || key === "dailyTemplatePath"
      || key === "backlogPath"
      || key === "routinesPath"
    ) {
      await this.host.updateSettings({ [key]: value });
    }
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Папка ежедневок")
      .setDesc("Путь от корня хранилища без начального слеша.")
      .addText((text) => text
        .setPlaceholder("Ежедневки")
        .setValue(this.host.settings.dailyFolder)
        .onChange(async (value) => {
          await this.host.updateSettings({ dailyFolder: value });
        }));

    new Setting(containerEl)
      .setName("Шаблон ежедневки")
      .setDesc("Используется при создании следующего дня. Если файла нет, создаётся встроенный шаблон.")
      .addText((text) => text
        .setPlaceholder("98_Templates/Ежедневка.md")
        .setValue(this.host.settings.dailyTemplatePath)
        .onChange(async (value) => {
          await this.host.updateSettings({ dailyTemplatePath: value });
        }));

    new Setting(containerEl)
      .setName("Файл бэклога")
      .setDesc("Путь к заметке с задачами без назначенного дня.")
      .addText((text) => text
        .setPlaceholder("Бэклог.md")
        .setValue(this.host.settings.backlogPath)
        .onChange(async (value) => {
          await this.host.updateSettings({ backlogPath: value });
        }));

    new Setting(containerEl)
      .setName("Файл рутин")
      .setDesc("Путь к заметке с правилами. Используй визуальный редактор, а JSON оставь для сложных ручных правок.")
      .addText((text) => text
        .setPlaceholder("Рутины.md")
        .setValue(this.host.settings.routinesPath)
        .onChange(async (value) => {
          await this.host.updateSettings({ routinesPath: value });
        }))
      .addButton((button) => button
        .setButtonText("Управлять")
        .setCta()
        .onClick(() => this.host.openRoutineManager()));

    new Setting(containerEl)
      .setName("Группы задач")
      .setDesc("Названия todo-callout через запятую; порядок используется в ежедневках и окнах выбора.")
      .addText((text) => text
        .setPlaceholder("Рабочее, Личное, Покупки")
        .setValue(this.host.settings.groups.join(", "))
        .onChange(async (value) => {
          await this.host.updateSettings({ groups: parseList(value) });
        }));

    new Setting(containerEl)
      .setName("Названия дней недели")
      .setDesc("Ровно семь значений через запятую, начиная с воскресенья.")
      .addText((text) => text
        .setPlaceholder("ВСК, ПН, ВТ, СР, ЧТ, ПТ, СБ")
        .setValue(this.host.settings.weekdayLabels.join(", "))
        .onChange(async (value) => {
          await this.host.updateSettings({ weekdayLabels: parseList(value) });
        }));
  }
}
