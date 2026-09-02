import {
  App,
  Plugin,
  PluginSettingTab,
  Setting,
} from "obsidian";
import type { SettingDefinitionItem } from "obsidian";

import type { DailyFlowSettings } from "./settings-model";
import { isSupportedLocale, localeWeekdayLabels } from "./locale";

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
        name: "Daily notes folder",
        desc: "Path from the vault root, without a leading slash.",
        control: {
          type: "text",
          key: "dailyFolder",
          placeholder: "Daily notes",
          validate: (value) => value.trim() ? undefined : "Enter a folder.",
        },
      },
      {
        name: "Daily-note template",
        desc: "Used when creating a new day. The built-in template is used when this file does not exist.",
        control: {
          type: "text",
          key: "dailyTemplatePath",
          placeholder: "Templates/Daily note.md",
          validate: (value) => value.trim() ? undefined : "Enter a template path.",
        },
      },
      {
        name: "Backlog note",
        desc: "Path to the note containing tasks without an assigned day.",
        control: {
          type: "text",
          key: "backlogPath",
          placeholder: "Backlog.md",
          validate: (value) => value.trim() ? undefined : "Enter a backlog path.",
        },
      },
      {
        name: "Routines note",
        desc: "Path to the note containing routine rules. Use the visual editor to make changes.",
        control: {
          type: "text",
          key: "routinesPath",
          placeholder: "Routines.md",
          validate: (value) => value.trim() ? undefined : "Enter a routines path.",
        },
      },
      {
        name: "Task groups",
        desc: "Comma-separated todo callout titles. Their order is used in daily notes and pickers.",
        control: {
          type: "text",
          key: "groups",
          placeholder: "Work, Personal, Shopping",
          validate: (value) => parseList(value).length > 0
            ? undefined
            : "Enter at least one group.",
        },
      },
      {
        name: "Weekday label source",
        desc: "Use Intl locale data or provide seven custom labels.",
        control: {
          type: "dropdown",
          key: "weekdayLabelSource",
          options: { locale: "Locale", custom: "Custom labels" },
        },
      },
      {
        name: "Date locale",
        desc: "Use auto for the runtime locale, or any supported BCP 47 tag such as en, ru, de-CH, or eo.",
        control: {
          type: "text",
          key: "locale",
          placeholder: "auto",
          validate: (value) => isSupportedLocale(value.trim())
            ? undefined
            : "Enter auto or a supported BCP 47 locale tag.",
        },
      },
      {
        name: "Custom weekday labels",
        desc: "Exactly seven comma-separated labels, from Monday through Sunday. Used only in custom mode.",
        control: {
          type: "text",
          key: "weekdayLabels",
          placeholder: "MON, TUE, WED, THU, FRI, SAT, SUN",
          validate: (value) => parseList(value).length === 7
            ? undefined
            : "Enter seven labels.",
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
    if (key === "weekdayLabelSource" && (value === "locale" || value === "custom")) {
      await this.host.updateSettings({ weekdayLabelSource: value });
      return;
    }
    if (
      key === "dailyFolder"
      || key === "dailyTemplatePath"
      || key === "backlogPath"
      || key === "routinesPath"
      || key === "locale"
    ) {
      await this.host.updateSettings({ [key]: value });
    }
  }

  // Keep the imperative renderer for Obsidian versions before declarative settings.
  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Daily notes folder")
      .setDesc("Path from the vault root, without a leading slash.")
      .addText((text) => text
        .setPlaceholder("Daily notes")
        .setValue(this.host.settings.dailyFolder)
        .onChange(async (value) => {
          await this.host.updateSettings({ dailyFolder: value });
        }));

    new Setting(containerEl)
      .setName("Daily-note template")
      .setDesc("Used when creating a new day. The built-in template is used when this file does not exist.")
      .addText((text) => text
        .setPlaceholder("Templates/Daily note.md")
        .setValue(this.host.settings.dailyTemplatePath)
        .onChange(async (value) => {
          await this.host.updateSettings({ dailyTemplatePath: value });
        }));

    new Setting(containerEl)
      .setName("Backlog note")
      .setDesc("Path to the note containing tasks without an assigned day.")
      .addText((text) => text
        .setPlaceholder("Backlog.md")
        .setValue(this.host.settings.backlogPath)
        .onChange(async (value) => {
          await this.host.updateSettings({ backlogPath: value });
        }));

    new Setting(containerEl)
      .setName("Routines note")
      .setDesc("Path to the rules note. Use the visual editor normally and JSON for advanced edits.")
      .addText((text) => text
        .setPlaceholder("Routines.md")
        .setValue(this.host.settings.routinesPath)
        .onChange(async (value) => {
          await this.host.updateSettings({ routinesPath: value });
        }))
      .addButton((button) => button
        .setButtonText("Manage")
        .setCta()
        .onClick(() => this.host.openRoutineManager()));

    new Setting(containerEl)
      .setName("Task groups")
      .setDesc("Comma-separated todo callout titles. Their order is used in daily notes and pickers.")
      .addText((text) => text
        .setPlaceholder("Work, personal, shopping")
        .setValue(this.host.settings.groups.join(", "))
        .onChange(async (value) => {
          await this.host.updateSettings({ groups: parseList(value) });
        }));

    new Setting(containerEl)
      .setName("Weekday label source")
      .setDesc("Locale mode uses the selected language. Custom mode uses the labels below.")
      .addDropdown((dropdown) => dropdown
        .addOption("locale", "Locale")
        .addOption("custom", "Custom labels")
        .setValue(this.host.settings.weekdayLabelSource)
        .onChange(async (value) => {
          await this.host.updateSettings({ weekdayLabelSource: value as "locale" | "custom" });
        }));

    new Setting(containerEl)
      .setName("Date locale")
      .setDesc(`Use auto for the runtime locale, or a BCP 47 tag. Current labels: ${localeWeekdayLabels(this.host.settings.locale).join(", ")}`)
      .addText((text) => text
        .setPlaceholder("Auto")
        .setValue(this.host.settings.locale)
        .onChange(async (value) => {
          await this.host.updateSettings({ locale: value });
        }));

    new Setting(containerEl)
      .setName("Custom weekday labels")
      .setDesc("Exactly seven comma-separated labels, from monday through sunday.")
      .addText((text) => text
        .setPlaceholder("Mon, tue, wed, thu, fri, sat, sun")
        .setValue(this.host.settings.weekdayLabels.join(", "))
        .onChange(async (value) => {
          await this.host.updateSettings({ weekdayLabels: parseList(value) });
        }));
  }
}
