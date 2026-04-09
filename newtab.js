import { getAllSavedTabs } from "./storage.js";

const clockEl = document.getElementById("clock");
const dateEl = document.getElementById("date");
const inboxBtn = document.getElementById("tab-inbox-button");

const formatTime = (d) =>
  d.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true
  });

const formatDate = (d) =>
  d.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric"
  });

const tick = () => {
  const now = new Date();
  clockEl.textContent = formatTime(now);
  dateEl.textContent = formatDate(now);
};

const updateInboxButtonLabel = async () => {
  const items = await getAllSavedTabs();
  const n = items.length;
  inboxBtn.textContent =
    n === 0 ? "Tab Inbox · empty" : `Tab Inbox · ${n} saved`;
};

const onStorageChanged = (changes, areaName) => {
  if (areaName !== "sync" && areaName !== "local") {
    return;
  }

  const legacySavedTabs = Object.prototype.hasOwnProperty.call(
    changes,
    "savedTabs"
  );
  const tabKeyChanged = Object.keys(changes).some((key) =>
    key.startsWith("tab_")
  );

  if (!legacySavedTabs && !tabKeyChanged) {
    return;
  }

  void updateInboxButtonLabel();
};

const openTabInbox = async () => {
  try {
    await chrome.action.openPopup();
  } catch {
    await chrome.tabs.create({
      url: chrome.runtime.getURL("popup.html")
    });
  }
};

document.addEventListener("DOMContentLoaded", async () => {
  tick();
  window.setInterval(tick, 1000);

  await updateInboxButtonLabel();
  chrome.storage.onChanged.addListener(onStorageChanged);

  inboxBtn.addEventListener("click", () => {
    void openTabInbox();
  });
});
