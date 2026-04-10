import {
  getAllSavedTabs,
  removeSavedTabItem,
  setSavedTabItem,
  setSavedTabItemsBatch
} from "./storage.js";
import {
  applyAppearanceToDocument,
  canGenerateAiSummaries,
  readSettings
} from "./settings-store.js";
import {
  buildAllTags,
  createChipButton,
  createSavedItemCard,
  getSnoozeTimestamp,
  sortSavedTabsForDisplay
} from "./inbox-ui.js";

let saveTabButton;
let saveAllTabsButton;
let exportCsvButton;
let settingsButton;
let openWorkspaceButton;
let savedList;
let savedCount;
let saveActionFeedback;
let tagSelector;

let saveFeedbackClearTimeoutId;
let savedTabsSnapshot = [];
let tabInboxSettings = null;
let allTags = [];
let selectedTags = new Set();
let openSnoozeMenuItemId = null;

const hasSavedTabStorageChange = (changes) =>
  Object.keys(changes).some(
    (key) => key === "savedTabs" || key.startsWith("tab_")
  );

const setFeedback = (message, tone = "") => {
  saveActionFeedback.textContent = message;
  if (tone) {
    saveActionFeedback.dataset.tone = tone;
  } else {
    delete saveActionFeedback.dataset.tone;
  }
};

const flashFeedback = (message, tone = "success", duration = 2200) => {
  setFeedback(message, tone);
  clearTimeout(saveFeedbackClearTimeoutId);
  saveFeedbackClearTimeoutId = window.setTimeout(() => {
    setFeedback("");
  }, duration);
};

const openSavedTab = async (url) => {
  await chrome.tabs.create({ url });
};

const openWorkspace = async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL("newtab.html") });
};

const sanitizeSelectedTags = () => {
  const validIds = new Set(allTags.map((tag) => tag.id));
  selectedTags = new Set([...selectedTags].filter((tagId) => validIds.has(tagId)));
};

const updateSavedCount = () => {
  const count = savedTabsSnapshot.length;
  const label = count === 1 ? "item" : "items";
  savedCount.textContent = `${count} ${label} saved`;
};

const renderTagSelector = () => {
  tagSelector.replaceChildren();

  for (const tag of allTags) {
    tagSelector.append(
      createChipButton({
        label: tag.label,
        isSelected: selectedTags.has(tag.id),
        tint: tag.color,
        onClick: () => {
          if (selectedTags.has(tag.id)) {
            selectedTags.delete(tag.id);
          } else {
            selectedTags.add(tag.id);
          }
          renderTagSelector();
        }
      })
    );
  }
};

const getVisibleItems = () => {
  return sortSavedTabsForDisplay(savedTabsSnapshot).slice(0, 4);
};

const renderSavedListFromSnapshot = () => {
  savedList.replaceChildren();
  updateSavedCount();

  if (savedTabsSnapshot.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "empty-state";
    emptyState.textContent =
      "Nothing is saved yet. Use Save & Close to turn browser clutter into an actionable inbox.";
    savedList.append(emptyState);
    return;
  }

  const visibleItems = getVisibleItems();
  for (const item of visibleItems) {
    savedList.append(
      createSavedItemCard(item, {
        settings: tabInboxSettings,
        allTags,
        variant: "popup",
        isSnoozeMenuOpen: openSnoozeMenuItemId === item.id,
        onOpen: openSavedTab,
        onDelete: async (itemId) => {
          await removeSavedTabItem(itemId);
          openSnoozeMenuItemId = null;
          await refreshInbox();
          flashFeedback("Removed saved tab.");
        },
        onToggleSnooze: (itemId) => {
          openSnoozeMenuItemId =
            openSnoozeMenuItemId === itemId ? null : itemId;
          renderSavedListFromSnapshot();
        },
        onSelectSnooze: async (itemId, option) => {
          const items = await getAllSavedTabs();
          const existing = items.find((entry) => entry.id === itemId);
          if (!existing) {
            return;
          }

          await setSavedTabItem({
            ...existing,
            snoozedUntil: getSnoozeTimestamp(option)
          });
          await chrome.alarms.create(`snooze_${itemId}`, {
            when: getSnoozeTimestamp(option)
          });
          openSnoozeMenuItemId = null;
          await refreshInbox();
          flashFeedback("Snoozed saved tab.");
        }
      })
    );
  }

  if (savedTabsSnapshot.length > visibleItems.length) {
    const previewNote = document.createElement("p");
    previewNote.className = "field-help";
    previewNote.textContent = `Showing the latest ${visibleItems.length} saved tabs. Open the workspace for the full inbox.`;
    savedList.append(previewNote);
  }
};

const refreshInbox = async () => {
  tabInboxSettings = await readSettings();
  applyAppearanceToDocument(document, tabInboxSettings);
  allTags = buildAllTags(tabInboxSettings);
  sanitizeSelectedTags();
  savedTabsSnapshot = await getAllSavedTabs();
  renderTagSelector();
  renderSavedListFromSnapshot();
};

const queueSummaryGeneration = (items) => {
  if (!canGenerateAiSummaries(tabInboxSettings)) {
    return;
  }

  void chrome.runtime.sendMessage({
    type: "tab-inbox:generate-summaries",
    items: items.map((item) => ({
      itemId: item.id,
      title: item.title,
      url: item.url
    }))
  });
};

const isHttpOrHttpsUrl = (url) =>
  typeof url === "string" &&
  (url.startsWith("http://") || url.startsWith("https://"));

const escapeCsvField = (value) => {
  const stringValue = String(value ?? "");
  if (
    stringValue.includes("\"") ||
    stringValue.includes(",") ||
    stringValue.includes("\n") ||
    stringValue.includes("\r")
  ) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }
  return stringValue;
};

const exportSavedTabsAsCsv = async () => {
  const items = await getAllSavedTabs();
  const lines = ["id,title,url,savedAt,tags,summary"];

  for (const item of items) {
    lines.push(
      [
        escapeCsvField(item.id),
        escapeCsvField(item.title),
        escapeCsvField(item.url),
        escapeCsvField(new Date(item.savedAt).toISOString()),
        escapeCsvField(Array.isArray(item.tags) ? item.tags.join("|") : ""),
        escapeCsvField(item.summary ?? "")
      ].join(",")
    );
  }

  const blob = new Blob([lines.join("\n")], {
    type: "text/csv;charset=utf-8"
  });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = "tab-inbox-export.csv";
  anchor.click();
  URL.revokeObjectURL(objectUrl);
  flashFeedback("Exported CSV.");
};

const saveCurrentTab = async () => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];

  if (!tab?.id || !isHttpOrHttpsUrl(tab.url)) {
    flashFeedback("Only normal web tabs can be saved.", "error", 2800);
    return;
  }

  const savedItem = {
    id: Date.now().toString(),
    url: tab.url,
    title: tab.title ?? tab.url,
    favicon: tab.favIconUrl ?? "",
    savedAt: Date.now(),
    tags: [...selectedTags],
    snoozedUntil: null,
    summaryStatus: canGenerateAiSummaries(tabInboxSettings)
      ? "pending"
      : "unavailable"
  };

  await setSavedTabItem(savedItem);
  selectedTags = new Set();
  openSnoozeMenuItemId = null;
  await refreshInbox();
  flashFeedback("Saved current tab.");
  queueSummaryGeneration([savedItem]);
  await chrome.tabs.remove(tab.id);
};

const saveAllTabsInWindow = async () => {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const existingItems = await getAllSavedTabs();
  const existingUrls = new Set(existingItems.map((item) => item.url));
  const baseId = Date.now();
  const newItems = [];

  for (const [index, tab] of tabs.entries()) {
    if (!isHttpOrHttpsUrl(tab.url) || existingUrls.has(tab.url)) {
      continue;
    }

    existingUrls.add(tab.url);
    newItems.push({
      id: `${baseId}-${index}`,
      url: tab.url,
      title: tab.title ?? tab.url,
      favicon: tab.favIconUrl ?? "",
      savedAt: Date.now(),
      tags: [],
      snoozedUntil: null,
      summaryStatus: canGenerateAiSummaries(tabInboxSettings)
        ? "pending"
        : "unavailable"
    });
  }

  await setSavedTabItemsBatch(newItems);
  openSnoozeMenuItemId = null;
  await refreshInbox();

  if (newItems.length === 0) {
    flashFeedback("No new tabs to save.", "error", 2400);
    return;
  }

  const label = newItems.length === 1 ? "tab" : "tabs";
  flashFeedback(`Saved ${newItems.length} new ${label}.`);
  queueSummaryGeneration(newItems);
};

document.addEventListener("DOMContentLoaded", async () => {
  saveTabButton = document.getElementById("save-tab-button");
  saveAllTabsButton = document.getElementById("save-all-tabs-button");
  exportCsvButton = document.getElementById("export-csv-button");
  settingsButton = document.getElementById("settings-button");
  openWorkspaceButton = document.getElementById("open-workspace-button");
  savedList = document.getElementById("saved-list");
  savedCount = document.getElementById("saved-count");
  saveActionFeedback = document.getElementById("save-action-feedback");
  tagSelector = document.getElementById("tag-selector");

  await refreshInbox();
  setFeedback("");

  settingsButton.addEventListener("click", async () => {
    await chrome.runtime.openOptionsPage();
  });

  openWorkspaceButton.addEventListener("click", async () => {
    await openWorkspace();
  });

  saveTabButton.addEventListener("click", async () => {
    await saveCurrentTab();
  });

  saveAllTabsButton.addEventListener("click", async () => {
    await saveAllTabsInWindow();
  });

  exportCsvButton.addEventListener("click", async () => {
    await exportSavedTabsAsCsv();
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && Object.prototype.hasOwnProperty.call(changes, "tabInboxSettings")) {
      void refreshInbox();
      return;
    }

    if ((areaName === "local" || areaName === "sync") && hasSavedTabStorageChange(changes)) {
      void refreshInbox();
    }
  });
});
