import { getAllSavedTabs } from "./storage.js";
import { DEFAULT_SETTINGS } from "./settings-defaults.js";
import {
  APPEARANCE_DENSITY_OPTIONS,
  APPEARANCE_FEEL_OPTIONS,
  WORKSPACE_LAYOUT_OPTIONS,
  TAG_COLOR_PALETTE,
  applyAppearanceToDocument,
  readSettings,
  writeSettings
} from "./settings-store.js";

let form;
let feedback;
let resetButton;
let addTagButton;
let customTagsList;
let openWorkspaceButton;
let customTagsDraft = [];

const setFeedback = (message, tone = "") => {
  feedback.textContent = message;
  if (tone) {
    feedback.dataset.tone = tone;
  } else {
    delete feedback.dataset.tone;
  }
};

const openWorkspace = async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL("newtab.html") });
};

const applyBadgePreference = async (badgeEnabled) => {
  if (!badgeEnabled) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }

  const savedTabs = await getAllSavedTabs();
  const count = savedTabs.length;
  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#4F7CFF" });
};

const populateSelect = (selectEl, options) => {
  selectEl.replaceChildren();
  for (const option of options) {
    const node = document.createElement("option");
    node.value = option.value;
    node.textContent = option.label;
    selectEl.append(node);
  }
};

const cloneTagDraft = (tag, index) => ({
  id: tag?.id ?? "",
  label: tag?.label ?? "",
  color: tag?.color ?? TAG_COLOR_PALETTE[index % TAG_COLOR_PALETTE.length]
});

const renderCustomTags = () => {
  customTagsList.replaceChildren();

  if (customTagsDraft.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "empty-state";
    emptyState.textContent =
      "No custom tags yet. Add a few to create your own inbox buckets.";
    customTagsList.append(emptyState);
    return;
  }

  customTagsDraft.forEach((tag, index) => {
    const row = document.createElement("div");
    row.className = "custom-tag-row";

    const labelField = document.createElement("label");
    labelField.className = "custom-tag-row__label";
    labelField.innerHTML = '<span class="field-label">Label</span>';
    const labelInput = document.createElement("input");
    labelInput.type = "text";
    labelInput.value = tag.label;
    labelInput.placeholder = "Deep work";
    labelInput.addEventListener("input", () => {
      customTagsDraft[index].label = labelInput.value;
    });
    labelField.append(labelInput);

    const colorInput = document.createElement("input");
    colorInput.type = "color";
    colorInput.value = tag.color;
    colorInput.setAttribute("aria-label", `Tag color ${index + 1}`);
    colorInput.addEventListener("input", () => {
      customTagsDraft[index].color = colorInput.value;
    });

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "secondary-button custom-tag-row__remove";
    removeButton.textContent = "Remove";
    removeButton.addEventListener("click", () => {
      customTagsDraft.splice(index, 1);
      renderCustomTags();
      syncAppearancePreview();
    });

    row.append(labelField, colorInput, removeButton);
    customTagsList.append(row);
  });
};

const serializeForm = () => ({
  dailyReminderEnabled: form.dailyReminderEnabled.checked,
  notificationEnabled: form.notificationEnabled.checked,
  notificationTime: form.notificationTime.value || DEFAULT_SETTINGS.notificationTime,
  badgeEnabled: form.badgeEnabled.checked,
  compactView: form.compactView.checked,
  amberThresholdDays: Math.max(
    0,
    Number.parseInt(form.amberThresholdDays.value, 10) || 0
  ),
  redThresholdDays: Math.max(
    Math.max(0, Number.parseInt(form.amberThresholdDays.value, 10) || 0),
    Number.parseInt(form.redThresholdDays.value, 10) || 0
  ),
  customTags: customTagsDraft
    .map((tag) => ({
      id: tag.id,
      label: tag.label.trim(),
      color: tag.color
    }))
    .filter((tag) => tag.label),
  appearanceFeel: form.appearanceFeel.value,
  appearanceDensity: form.appearanceDensity.value,
  workspaceLayout: form.workspaceLayout.value,
  anthropicApiKey: form.anthropicApiKey.value.trim()
});

const syncAppearancePreview = () => {
  applyAppearanceToDocument(document, serializeForm());
};

const populateForm = (settings) => {
  form.dailyReminderEnabled.checked = Boolean(settings.dailyReminderEnabled);
  form.notificationEnabled.checked = Boolean(settings.notificationEnabled);
  form.notificationTime.value = settings.notificationTime;
  form.badgeEnabled.checked = Boolean(settings.badgeEnabled);
  form.compactView.checked = Boolean(settings.compactView);
  form.amberThresholdDays.value = String(settings.amberThresholdDays);
  form.redThresholdDays.value = String(settings.redThresholdDays);
  form.appearanceFeel.value = settings.appearanceFeel;
  form.appearanceDensity.value = settings.appearanceDensity;
  form.workspaceLayout.value = settings.workspaceLayout;
  form.anthropicApiKey.value = settings.anthropicApiKey;

  customTagsDraft = settings.customTags.map(cloneTagDraft);
  renderCustomTags();
  syncAppearancePreview();
};

document.addEventListener("DOMContentLoaded", async () => {
  form = document.getElementById("settings-form");
  feedback = document.getElementById("settings-feedback");
  resetButton = document.getElementById("reset-button");
  addTagButton = document.getElementById("add-tag-button");
  customTagsList = document.getElementById("custom-tags-list");
  openWorkspaceButton = document.getElementById("open-workspace-button");

  populateSelect(document.getElementById("appearance-feel"), APPEARANCE_FEEL_OPTIONS);
  populateSelect(document.getElementById("appearance-density"), APPEARANCE_DENSITY_OPTIONS);
  populateSelect(document.getElementById("workspace-layout"), WORKSPACE_LAYOUT_OPTIONS);

  const settings = await readSettings();
  populateForm(settings);
  setFeedback("");

  openWorkspaceButton.addEventListener("click", async () => {
    await openWorkspace();
  });

  addTagButton.addEventListener("click", () => {
    customTagsDraft.push(cloneTagDraft(null, customTagsDraft.length));
    renderCustomTags();
    syncAppearancePreview();
  });

  form.addEventListener("input", () => {
    syncAppearancePreview();
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    try {
      const normalized = await writeSettings(serializeForm());
      await applyBadgePreference(normalized.badgeEnabled);
      populateForm(normalized);
      setFeedback("Settings saved.", "success");
    } catch {
      setFeedback("Unable to save settings.", "error");
    }
  });

  resetButton.addEventListener("click", async () => {
    try {
      const normalized = await writeSettings(DEFAULT_SETTINGS);
      await applyBadgePreference(normalized.badgeEnabled);
      populateForm(normalized);
      setFeedback("Defaults restored.", "success");
    } catch {
      setFeedback("Unable to reset settings.", "error");
    }
  });
});
