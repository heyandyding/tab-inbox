import { getAllSavedTabs } from "./storage.js";
import { DEFAULT_SETTINGS } from "./settings-defaults.js";

const SETTINGS_KEY = "tabInboxSettings";

const form = document.getElementById("settings-form");
const feedback = document.getElementById("settings-feedback");
const resetButton = document.getElementById("reset-button");

const readSettings = async () => {
  const { [SETTINGS_KEY]: raw } = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(raw || {}) };
};

const setFeedback = (message, tone = "") => {
  feedback.textContent = message;
  if (tone) {
    feedback.dataset.tone = tone;
  } else {
    delete feedback.dataset.tone;
  }
};

const applyBadgePreference = async (badgeEnabled) => {
  if (!badgeEnabled) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }

  const savedTabs = await getAllSavedTabs();
  const count = savedTabs.length;
  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#3B82F6" });
};

const populateForm = (settings) => {
  form.dailyReminderEnabled.checked = Boolean(settings.dailyReminderEnabled);
  form.notificationEnabled.checked = Boolean(settings.notificationEnabled);
  form.notificationTime.value = settings.notificationTime;
  form.badgeEnabled.checked = Boolean(settings.badgeEnabled);
  form.compactView.checked = Boolean(settings.compactView);
  form.amberThresholdDays.value = String(settings.amberThresholdDays);
  form.redThresholdDays.value = String(settings.redThresholdDays);
  form.customTags.value = Array.isArray(settings.customTags)
    ? settings.customTags.join(", ")
    : "";
};

const serializeForm = () => {
  const amberThresholdDays = Math.max(
    0,
    Number.parseInt(form.amberThresholdDays.value, 10) || 0
  );
  const redThresholdDays = Math.max(
    amberThresholdDays,
    Number.parseInt(form.redThresholdDays.value, 10) || amberThresholdDays
  );
  const customTags = form.customTags.value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);

  return {
    dailyReminderEnabled: form.dailyReminderEnabled.checked,
    notificationEnabled: form.notificationEnabled.checked,
    notificationTime: form.notificationTime.value || DEFAULT_SETTINGS.notificationTime,
    badgeEnabled: form.badgeEnabled.checked,
    compactView: form.compactView.checked,
    amberThresholdDays,
    redThresholdDays,
    customTags
  };
};

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  try {
    const settings = serializeForm();
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
    await applyBadgePreference(settings.badgeEnabled);
    populateForm(settings);
    setFeedback("Settings saved.", "success");
  } catch {
    setFeedback("Unable to save settings.", "error");
  }
});

resetButton.addEventListener("click", async () => {
  try {
    await chrome.storage.local.set({ [SETTINGS_KEY]: DEFAULT_SETTINGS });
    await applyBadgePreference(DEFAULT_SETTINGS.badgeEnabled);
    populateForm(DEFAULT_SETTINGS);
    setFeedback("Defaults restored.", "success");
  } catch {
    setFeedback("Unable to reset settings.", "error");
  }
});

document.addEventListener("DOMContentLoaded", async () => {
  const settings = await readSettings();
  populateForm(settings);
  setFeedback("");
});
