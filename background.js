import {
  getAllSavedTabs,
  setSavedTabItem
} from "./storage.js";
import { DEFAULT_SETTINGS } from "./settings-defaults.js";

const DAILY_REMINDER_ALARM = "dailyReminder";
/** Must match alarms created in popup.js: `snooze_${itemId}` */
const SNOOZE_ALARM_PREFIX = "snooze_";

const TAB_KEY_PREFIX = "tab_";

const SETTINGS_KEY = "tabInboxSettings";

const NOTIFICATION_TIME_TO_HOUR = {
  morning: 9,
  afternoon: 14,
  evening: 19
};

const getTabInboxSettings = async () => {
  const { [SETTINGS_KEY]: raw } = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(raw || {}) };
};

const getHourForNotificationTime = (notificationTime) =>
  NOTIFICATION_TIME_TO_HOUR[notificationTime] ??
  NOTIFICATION_TIME_TO_HOUR[DEFAULT_SETTINGS.notificationTime] ??
  9;

const getNextNotificationWhenMs = (hour) => {
  const now = new Date();
  const target = new Date(now);
  target.setHours(hour, 0, 0, 0);
  target.setMilliseconds(0);

  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }

  return target.getTime();
};

const scheduleAlarm = async () => {
  const settings = await getTabInboxSettings();
  const hour = getHourForNotificationTime(settings.notificationTime);
  const when = getNextNotificationWhenMs(hour);

  await chrome.alarms.clear(DAILY_REMINDER_ALARM);
  await chrome.alarms.create(DAILY_REMINDER_ALARM, {
    when,
    periodInMinutes: 1440
  });
};

const updateBadgeCount = async (savedTabs) => {
  const count = Array.isArray(savedTabs) ? savedTabs.length : 0;

  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#3B82F6" });
};

const syncBadgeFromStorage = async () => {
  const savedTabs = await getAllSavedTabs();
  await updateBadgeCount(savedTabs);
};

const showDailyReminderNotification = async () => {
  const settings = await getTabInboxSettings();

  if (!settings.dailyReminderEnabled) {
    return;
  }

  if (!settings.notificationEnabled) {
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
    buttons: [{ title: "Open Tab Inbox" }]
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

  await setSavedTabItem({
    ...item,
    snoozedUntil: null
  });
};

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName === "local" && changes[SETTINGS_KEY]) {
    const ch = changes[SETTINGS_KEY];
    const oldT =
      ch.oldValue?.notificationTime ?? DEFAULT_SETTINGS.notificationTime;
    const newT =
      ch.newValue?.notificationTime ?? DEFAULT_SETTINGS.notificationTime;

    if (oldT !== newT) {
      await scheduleAlarm();
    }
  }

  if (areaName !== "sync" && areaName !== "local") {
    return;
  }

  const hasTabKey = Object.keys(changes).some((key) =>
    key.startsWith(TAB_KEY_PREFIX)
  );

  if (!hasTabKey) {
    return;
  }

  const savedTabs = await getAllSavedTabs();
  await updateBadgeCount(savedTabs);
});

chrome.runtime.onInstalled.addListener(async () => {
  const { [SETTINGS_KEY]: existing } = await chrome.storage.local.get(
    SETTINGS_KEY
  );

  if (existing == null) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: DEFAULT_SETTINGS });
  }

  await scheduleAlarm();
  await syncBadgeFromStorage();
});

chrome.runtime.onStartup.addListener(async () => {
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
  try {
    await chrome.action.openPopup();
  } catch {
    await chrome.tabs.create({
      url: chrome.runtime.getURL("popup.html")
    });
  }
});
