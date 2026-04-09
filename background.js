import {
  getAllSavedTabs,
  setSavedTabItem
} from "./storage.js";

const DAILY_REMINDER_ALARM = "dailyReminder";
/** Must match alarms created in popup.js: `snooze_${itemId}` */
const SNOOZE_ALARM_PREFIX = "snooze_";

const TAB_KEY_PREFIX = "tab_";

const updateBadgeCount = async (savedTabs) => {
  const count = Array.isArray(savedTabs) ? savedTabs.length : 0;

  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#3B82F6" });
};

const syncBadgeFromStorage = async () => {
  const savedTabs = await getAllSavedTabs();
  await updateBadgeCount(savedTabs);
};

const ensureDailyReminderAlarm = async () => {
  await chrome.alarms.create(DAILY_REMINDER_ALARM, {
    periodInMinutes: 1440
  });
};

const showDailyReminderNotification = async () => {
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
  await ensureDailyReminderAlarm();
  await syncBadgeFromStorage();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureDailyReminderAlarm();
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
