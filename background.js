import { getSummary } from "./ai.js";
import { getAllSavedTabs, setSavedTabItem } from "./storage.js";
import { SETTINGS_KEY, readSettings, writeSettings } from "./settings-store.js";

const DAILY_REMINDER_ALARM = "dailyReminder";
const SNOOZE_ALARM_PREFIX = "snooze_";
const TAB_KEY_PREFIX = "tab_";

const NOTIFICATION_TIME_TO_HOUR = {
  morning: 9,
  afternoon: 14,
  evening: 19
};

const getHourForNotificationTime = (notificationTime) =>
  NOTIFICATION_TIME_TO_HOUR[notificationTime] ??
  NOTIFICATION_TIME_TO_HOUR.morning ??
  9;

const getNextNotificationWhenMs = (hour) => {
  const now = new Date();
  const target = new Date(now);
  target.setHours(hour, 0, 0, 0);

  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }

  return target.getTime();
};

const openTabInboxWorkspace = async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL("newtab.html") });
};

const ensureSettingsInitialized = async () => {
  const settings = await readSettings();
  await writeSettings(settings);
  return settings;
};

const scheduleAlarm = async () => {
  const settings = await readSettings();
  const hour = getHourForNotificationTime(settings.notificationTime);
  const when = getNextNotificationWhenMs(hour);

  await chrome.alarms.clear(DAILY_REMINDER_ALARM);
  await chrome.alarms.create(DAILY_REMINDER_ALARM, {
    when,
    periodInMinutes: 1440
  });
};

const updateBadgeCount = async (savedTabs) => {
  const settings = await readSettings();
  if (!settings.badgeEnabled) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }

  const count = Array.isArray(savedTabs) ? savedTabs.length : 0;
  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#4F7CFF" });
};

const syncBadgeFromStorage = async () => {
  await updateBadgeCount(await getAllSavedTabs());
};

const showDailyReminderNotification = async () => {
  const settings = await readSettings();
  if (!settings.dailyReminderEnabled || !settings.notificationEnabled) {
    return;
  }

  const savedTabs = await getAllSavedTabs();
  const count = savedTabs.length;
  if (count === 0) {
    return;
  }

  const tabLabel = count === 1 ? "tab" : "tabs";

  await chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Tab Inbox",
    message: `You have ${count} ${tabLabel} waiting for you.`,
    buttons: [{ title: "Open Tab Inbox workspace" }]
  });
};

const handleSnoozeAlarm = async (itemId) => {
  const savedTabs = await getAllSavedTabs();
  const item = savedTabs.find((savedTab) => savedTab.id === itemId);
  if (!item) {
    return;
  }

  await chrome.notifications.create({
    type: "basic",
    iconUrl: "icons/icon128.png",
    title: "Tab Inbox",
    message: `Time to check this out: ${item.title || item.url}`
  });

  await setSavedTabItem({ ...item, snoozedUntil: null });
};

const handleGenerateSummariesMessage = async (items = []) => {
  for (const request of items) {
    const { itemId, title, url } = request ?? {};
    if (!itemId || !url) {
      continue;
    }

    const savedTabs = await getAllSavedTabs();
    const existing = savedTabs.find((savedTab) => savedTab.id === itemId);
    if (!existing) {
      continue;
    }

    const result = await getSummary(title || existing.title || url, url);

    if (result.status === "ready") {
      await setSavedTabItem({
        ...existing,
        summary: result.text,
        summaryStatus: "ready"
      });
    } else {
      await setSavedTabItem({
        ...existing,
        summaryStatus: "unavailable"
      });
    }
  }
};

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName === "local" && changes[SETTINGS_KEY]) {
    const oldNotificationTime = changes[SETTINGS_KEY].oldValue?.notificationTime;
    const newNotificationTime = changes[SETTINGS_KEY].newValue?.notificationTime;
    const oldBadgeEnabled = changes[SETTINGS_KEY].oldValue?.badgeEnabled;
    const newBadgeEnabled = changes[SETTINGS_KEY].newValue?.badgeEnabled;

    if (oldNotificationTime !== newNotificationTime) {
      await scheduleAlarm();
    }

    if (oldBadgeEnabled !== newBadgeEnabled) {
      await syncBadgeFromStorage();
    }
  }

  if (areaName !== "local" && areaName !== "sync") {
    return;
  }

  const hasTabKeyChange = Object.keys(changes).some(
    (key) => key === "savedTabs" || key.startsWith(TAB_KEY_PREFIX)
  );

  if (!hasTabKeyChange) {
    return;
  }

  await syncBadgeFromStorage();
});

chrome.runtime.onInstalled.addListener(async () => {
  await ensureSettingsInitialized();
  await scheduleAlarm();
  await syncBadgeFromStorage();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureSettingsInitialized();
  await scheduleAlarm();
  await syncBadgeFromStorage();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === DAILY_REMINDER_ALARM) {
    await showDailyReminderNotification();
    return;
  }

  if (alarm.name.startsWith(SNOOZE_ALARM_PREFIX)) {
    const itemId = alarm.name.slice(SNOOZE_ALARM_PREFIX.length);
    if (!itemId) {
      return;
    }

    await handleSnoozeAlarm(itemId);
  }
});

chrome.notifications.onButtonClicked.addListener(async () => {
  await openTabInboxWorkspace();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "tab-inbox:generate-summaries") {
    return undefined;
  }

  void handleGenerateSummariesMessage(message.items)
    .then(() => {
      sendResponse({ ok: true });
    })
    .catch((error) => {
      console.error("Unable to generate summaries", error);
      sendResponse({ ok: false });
    });
  return true;
});
