import { getSummary } from "./ai.js";
import {
  getAllSavedTabs,
  removeSavedTabItem,
  setSavedTabItem,
  setSavedTabItemsBatch
} from "./storage.js";
import { DEFAULT_SETTINGS } from "./settings-defaults.js";

let saveTabButton;
let saveAllTabsButton;
let exportCsvButton;
let settingsButton;
let savedList;
let savedCount;
let saveActionFeedback;
let searchInput;
let tagSelector;
let tagFilters;

let saveFeedbackClearTimeoutId;

let savedTabsSnapshot = [];
let tabInboxSettings = DEFAULT_SETTINGS;
/** Combined built-in + custom tag definitions (rebuilt when settings load). */
let allTags = [];
let selectedTags = new Set();
let activeTagFilter = "All";
let openSnoozeMenuItemId = null;

const BUILT_IN_TAGS = [
  { id: "read-later", label: "Read Later", color: "#3B82F6" },
  { id: "research", label: "Research", color: "#8B5CF6" },
  { id: "watch", label: "Watch", color: "#F59E0B" },
  { id: "build", label: "Build", color: "#22C55E" }
];

const LEGACY_LABEL_TO_ID = {
  "Read Later": "read-later",
  Research: "research",
  Watch: "watch",
  Build: "build"
};

const SNOOZE_OPTIONS = [
  { label: "In 1 hour", value: "1h" },
  { label: "In 3 hours", value: "3h" },
  { label: "Tomorrow morning (9am)", value: "tomorrow-9am" },
  { label: "In 2 days", value: "2d" }
];

const UNSELECTED_CHIP_STYLE = {
  background: "#ffffff",
  color: "#334155",
  borderColor: "#cbd5e1"
};

const buildAllTags = (settings = tabInboxSettings) => {
  const custom = Array.isArray(settings?.customTags) ? settings.customTags : [];
  const validCustom = custom.filter(
    (t) =>
      t &&
      typeof t.id === "string" &&
      t.id.trim() &&
      typeof t.label === "string" &&
      t.label.trim() &&
      typeof t.color === "string"
  );
  return [...BUILT_IN_TAGS, ...validCustom];
};

const itemHasTag = (item, tagId) => {
  const tags = item.tags ?? [];
  if (tags.includes(tagId)) {
    return true;
  }

  for (const [label, id] of Object.entries(LEGACY_LABEL_TO_ID)) {
    if (id === tagId && tags.includes(label)) {
      return true;
    }
  }

  return false;
};

const resolveTagForDisplay = (tagIdOrLegacy) => {
  const byId = allTags.find((t) => t.id === tagIdOrLegacy);
  if (byId) {
    return { label: byId.label, color: byId.color, textColor: "#ffffff" };
  }

  const byBuiltInLabel = BUILT_IN_TAGS.find((t) => t.label === tagIdOrLegacy);
  if (byBuiltInLabel) {
    return {
      label: byBuiltInLabel.label,
      color: byBuiltInLabel.color,
      textColor: "#ffffff"
    };
  }

  const byCustomLabel = allTags.find((t) => t.label === tagIdOrLegacy);
  if (byCustomLabel) {
    return {
      label: byCustomLabel.label,
      color: byCustomLabel.color,
      textColor: "#ffffff"
    };
  }

  return {
    label: String(tagIdOrLegacy),
    color: "#E2E8F0",
    textColor: "#64748b"
  };
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const MS_PER_HOUR = 1000 * 60 * 60;

const formatSnoozedUntil = (timestamp) => {
  const snoozeDate = new Date(timestamp);
  return snoozeDate.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
};

const loadTabInboxSettings = async () => {
  const { tabInboxSettings: raw } = await chrome.storage.local.get(
    "tabInboxSettings"
  );
  return { ...DEFAULT_SETTINGS, ...(raw || {}) };
};

const getRelativeSavedMeta = (savedAt, settings) => {
  const amber = Math.max(0, Number(settings.amberThresholdDays) || 0);
  const red = Math.max(amber, Number(settings.redThresholdDays) || amber);

  const elapsedMs = Math.max(Date.now() - savedAt, 0);
  const minutes = Math.floor(elapsedMs / (1000 * 60));
  const hours = Math.floor(elapsedMs / (1000 * 60 * 60));
  const days = Math.floor(elapsedMs / MS_PER_DAY);

  let text;
  if (days > 0) {
    text = `${days}d ago`;
  } else if (hours > 0) {
    text = `${hours}h ago`;
  } else if (minutes > 0) {
    text = `${minutes}m ago`;
  } else {
    text = "0m ago";
  }

  let color;
  if (days < amber) {
    color = "#22C55E";
  } else if (days <= red) {
    color = "#F59E0B";
  } else {
    color = "#EF4444";
  }

  return { text, color };
};

const getSnoozeTimestamp = (option) => {
  const now = new Date();

  if (option === "1h") {
    return Date.now() + MS_PER_HOUR;
  }

  if (option === "3h") {
    return Date.now() + 3 * MS_PER_HOUR;
  }

  if (option === "2d") {
    return Date.now() + 2 * MS_PER_DAY;
  }

  if (option === "tomorrow-9am") {
    const tomorrowMorning = new Date(now);
    tomorrowMorning.setDate(now.getDate() + 1);
    tomorrowMorning.setHours(9, 0, 0, 0);
    return tomorrowMorning.getTime();
  }

  return Date.now();
};

const updateSavedCount = (count) => {
  const label = count === 1 ? "item" : "items";
  savedCount.textContent = `${count} ${label} saved`;
};

const toggleTagSelection = (tagId) => {
  if (selectedTags.has(tagId)) {
    selectedTags.delete(tagId);
  } else {
    selectedTags.add(tagId);
  }

  renderTagSelector();
};

const setActiveTagFilter = (tagIdOrAll) => {
  activeTagFilter = tagIdOrAll;
  renderTagFilters();
  renderSavedListFromSnapshot();
};

const filterSavedTabsByQuery = (tabs, rawQuery) => {
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    return tabs;
  }

  return tabs.filter((item) => {
    const title = (item.title ?? "").toLowerCase();
    const url = (item.url ?? "").toLowerCase();
    return title.includes(q) || url.includes(q);
  });
};

const filterSavedTabsByTag = (tabs, tagIdOrAll) => {
  if (tagIdOrAll === "All") {
    return tabs;
  }

  return tabs.filter((item) => itemHasTag(item, tagIdOrAll));
};

const selectedStyleFromTag = (tag) => ({
  background: tag.color,
  color: "#ffffff",
  borderColor: tag.color
});

const createChipButton = (
  label,
  isSelected,
  onClick,
  selectedStyle,
  unselectedStyle = UNSELECTED_CHIP_STYLE
) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tag-chip";
  button.textContent = label;
  if (isSelected) {
    button.style.background = selectedStyle.background;
    button.style.color = selectedStyle.color;
    button.style.borderColor = selectedStyle.borderColor ?? selectedStyle.color;
  } else {
    button.style.background = unselectedStyle.background;
    button.style.color = unselectedStyle.color;
    button.style.borderColor = unselectedStyle.borderColor;
  }
  button.addEventListener("click", onClick);
  return button;
};

const renderTagSelector = () => {
  tagSelector.replaceChildren();

  for (const tag of allTags) {
    const button = createChipButton(
      tag.label,
      selectedTags.has(tag.id),
      () => {
        toggleTagSelection(tag.id);
      },
      selectedStyleFromTag(tag)
    );
    tagSelector.append(button);
  }
};

const renderTagFilters = () => {
  tagFilters.replaceChildren();

  const allButton = createChipButton(
    "All",
    activeTagFilter === "All",
    () => {
      setActiveTagFilter("All");
    },
    {
      background: "#E2E8F0",
      color: "#0F172A",
      borderColor: "#cbd5e1"
    }
  );
  tagFilters.append(allButton);

  for (const tag of allTags) {
    const button = createChipButton(
      tag.label,
      activeTagFilter === tag.id,
      () => {
        setActiveTagFilter(tag.id);
      },
      selectedStyleFromTag(tag)
    );
    tagFilters.append(button);
  }
};

const createTagPill = (tagIdOrLegacy) => {
  const resolved = resolveTagForDisplay(tagIdOrLegacy);
  const pill = document.createElement("span");
  pill.className = "tag-pill";
  pill.textContent = resolved.label;
  pill.style.background = resolved.color;
  pill.style.color = resolved.textColor;
  return pill;
};

const renderSavedListFromSnapshot = (settings = tabInboxSettings) => {
  savedList.replaceChildren();

  const total = savedTabsSnapshot.length;
  updateSavedCount(total);

  if (total === 0) {
    const emptyState = document.createElement("p");
    emptyState.textContent = "No tabs saved yet. Save one!";
    emptyState.style.margin = "16px 0 0";
    emptyState.style.color = "#64748b";
    savedList.append(emptyState);
    return;
  }

  const query = searchInput.value;
  const filteredByTag = filterSavedTabsByTag(savedTabsSnapshot, activeTagFilter);
  const matching = filterSavedTabsByQuery(filteredByTag, query);

  if (matching.length === 0) {
    const emptySearch = document.createElement("p");
    emptySearch.textContent =
      query.trim() || activeTagFilter !== "All"
        ? "No saved tabs match your filters."
        : "No saved tabs match your search.";
    emptySearch.style.margin = "16px 0 0";
    emptySearch.style.color = "#64748b";
    savedList.append(emptySearch);
    return;
  }

  for (const item of matching) {
    savedList.append(createSavedItemElement(item, settings));
  }
};

const openSavedTab = async (url) => {
  await chrome.tabs.create({ url });
};

const updateSavedTab = async (itemId, updater) => {
  const savedTabs = await getAllSavedTabs();
  const item = savedTabs.find((entry) => entry.id === itemId);
  if (!item) {
    return;
  }

  await setSavedTabItem(updater(item));
  await renderSavedTabs();
};

const deleteSavedTab = async (id) => {
  await removeSavedTabItem(id);
  await renderSavedTabs();
};

const toggleSnoozeMenu = (itemId) => {
  openSnoozeMenuItemId = openSnoozeMenuItemId === itemId ? null : itemId;
  renderSavedListFromSnapshot();
};

const snoozeSavedTab = async (itemId, option) => {
  const targetTimestamp = getSnoozeTimestamp(option);

  await updateSavedTab(itemId, (item) => ({
    ...item,
    snoozedUntil: targetTimestamp
  }));
  await chrome.alarms.create(`snooze_${itemId}`, {
    when: targetTimestamp
  });

  openSnoozeMenuItemId = null;
  renderSavedListFromSnapshot();
};

const createFavicon = (item) => {
  if (item.favicon) {
    const img = document.createElement("img");
    img.src = item.favicon;
    img.alt = "";
    img.width = 16;
    img.height = 16;
    img.style.borderRadius = "4px";
    img.style.flexShrink = "0";
    return img;
  }

  const placeholder = document.createElement("span");
  placeholder.setAttribute("aria-hidden", "true");
  placeholder.style.width = "16px";
  placeholder.style.height = "16px";
  placeholder.style.display = "inline-block";
  placeholder.style.borderRadius = "999px";
  placeholder.style.backgroundColor = "#cbd5e1";
  placeholder.style.flexShrink = "0";
  return placeholder;
};

const createSavedItemElement = (item, settings) => {
  const row = document.createElement("div");
  row.style.display = "flex";
  row.style.alignItems = "flex-start";
  row.style.gap = "10px";
  row.style.padding = "12px 0";
  row.style.borderBottom = "1px solid #e2e8f0";

  const favicon = createFavicon(item);

  const content = document.createElement("div");
  content.style.flex = "1";
  content.style.minWidth = "0";

  const link = document.createElement("a");
  link.href = item.url;
  link.textContent = item.title || item.url;
  link.style.color = "#0f172a";
  link.style.fontWeight = "600";
  link.style.textDecoration = "none";
  link.style.wordBreak = "break-word";
  link.addEventListener("click", async (event) => {
    event.preventDefault();
    await openSavedTab(item.url);
  });

  const timestamp = document.createElement("div");
  timestamp.style.marginTop = "4px";
  timestamp.style.fontSize = "12px";

  const { text, color } =
    item.snoozedUntil && item.snoozedUntil > Date.now()
      ? {
          text: `Snoozed until ${formatSnoozedUntil(item.snoozedUntil)}`,
          color: "#D97706"
        }
      : getRelativeSavedMeta(item.savedAt, settings);
  const timeSpan = document.createElement("span");
  timeSpan.textContent = text;
  timeSpan.style.color = color;
  timestamp.append(timeSpan);

  const tagRow = document.createElement("div");
  tagRow.style.display = "flex";
  tagRow.style.flexWrap = "wrap";
  tagRow.style.gap = "8px";
  tagRow.style.marginTop = "8px";

  for (const tag of item.tags ?? []) {
    tagRow.append(createTagPill(tag));
  }

  const actionRow = document.createElement("div");
  actionRow.style.display = "flex";
  actionRow.style.alignItems = "center";
  actionRow.style.gap = "8px";
  actionRow.style.marginTop = "8px";

  const snoozeButton = document.createElement("button");
  snoozeButton.type = "button";
  snoozeButton.textContent = "Snooze";
  snoozeButton.setAttribute("aria-label", `Snooze ${item.title || item.url}`);
  snoozeButton.style.padding = "4px 8px";
  snoozeButton.style.borderRadius = "999px";
  snoozeButton.style.border = "1px solid #cbd5e1";
  snoozeButton.style.background = "#ffffff";
  snoozeButton.style.color = "#475569";
  snoozeButton.style.fontSize = "12px";
  snoozeButton.style.fontWeight = "600";
  snoozeButton.addEventListener("click", () => {
    toggleSnoozeMenu(item.id);
  });

  actionRow.append(snoozeButton);

  const snoozeMenu = document.createElement("div");
  snoozeMenu.style.display = openSnoozeMenuItemId === item.id ? "flex" : "none";
  snoozeMenu.style.flexDirection = "column";
  snoozeMenu.style.gap = "6px";
  snoozeMenu.style.marginTop = "8px";

  for (const option of SNOOZE_OPTIONS) {
    const optionButton = document.createElement("button");
    optionButton.type = "button";
    optionButton.textContent = option.label;
    optionButton.style.textAlign = "left";
    optionButton.style.padding = "6px 8px";
    optionButton.style.border = "1px solid #e2e8f0";
    optionButton.style.borderRadius = "8px";
    optionButton.style.background = "#ffffff";
    optionButton.style.color = "#334155";
    optionButton.style.fontSize = "12px";
    optionButton.addEventListener("click", async () => {
      await snoozeSavedTab(item.id, option.value);
    });
    snoozeMenu.append(optionButton);
  }

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.textContent = "X";
  deleteButton.setAttribute("aria-label", `Delete ${item.title || item.url}`);
  deleteButton.style.width = "28px";
  deleteButton.style.minWidth = "28px";
  deleteButton.style.padding = "0";
  deleteButton.style.background = "#ef4444";
  deleteButton.style.color = "#ffffff";
  deleteButton.style.borderRadius = "999px";
  deleteButton.addEventListener("click", async () => {
    await deleteSavedTab(item.id);
  });

  content.append(link);
  if (item.summary) {
    const summaryLine = document.createElement("div");
    summaryLine.className = "saved-item-summary";
    summaryLine.textContent = item.summary;
    content.append(summaryLine);
  }
  content.append(timestamp);
  if ((item.tags ?? []).length > 0) {
    content.append(tagRow);
  }
  content.append(actionRow, snoozeMenu);
  row.append(favicon, content, deleteButton);

  return row;
};

const renderSavedTabs = async (preloadedSettings) => {
  tabInboxSettings =
    preloadedSettings ?? (await loadTabInboxSettings());
  allTags = buildAllTags(tabInboxSettings);
  savedTabsSnapshot = await getAllSavedTabs();
  renderSavedListFromSnapshot(tabInboxSettings);
};

const isHttpOrHttpsUrl = (url) =>
  typeof url === "string" &&
  (url.startsWith("http://") || url.startsWith("https://"));

const escapeCsvField = (value) => {
  const s = String(value ?? "");
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

const exportSavedTabsAsCsv = async () => {
  const items = await getAllSavedTabs();
  const lines = ["id,title,url,savedAt,tags"];

  for (const item of items) {
    const tagsJoined = Array.isArray(item.tags) ? item.tags.join("|") : "";
    lines.push(
      [
        escapeCsvField(item.id),
        escapeCsvField(item.title),
        escapeCsvField(item.url),
        escapeCsvField(new Date(item.savedAt).toISOString()),
        escapeCsvField(tagsJoined)
      ].join(",")
    );
  }

  const csv = lines.join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = "tab-inbox-export.csv";
  anchor.click();
  URL.revokeObjectURL(objectUrl);
};

const showSaveAllFeedback = (newCount) => {
  const label = newCount === 1 ? "tab" : "tabs";
  saveActionFeedback.textContent = `Saved ${newCount} new ${label}`;
  saveActionFeedback.hidden = false;

  clearTimeout(saveFeedbackClearTimeoutId);
  saveFeedbackClearTimeoutId = setTimeout(() => {
    saveActionFeedback.textContent = "";
    saveActionFeedback.hidden = true;
  }, 2000);
};

const saveAllTabsInWindow = async () => {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const savedTabs = await getAllSavedTabs();
  const existingUrls = new Set(savedTabs.map((item) => item.url));

  const baseId = Date.now();
  let added = 0;
  const newItems = [];

  for (const tab of tabs) {
    if (!tab.url || !isHttpOrHttpsUrl(tab.url)) {
      continue;
    }

    if (existingUrls.has(tab.url)) {
      continue;
    }

    existingUrls.add(tab.url);
    newItems.push({
      id: `${baseId}-${added}`,
      url: tab.url,
      title: tab.title ?? tab.url,
      favicon: tab.favIconUrl ?? "",
      savedAt: Date.now(),
      tags: [],
      snoozedUntil: null
    });
    added += 1;
  }

  if (added > 0) {
    await setSavedTabItemsBatch(newItems);
    await renderSavedTabs();
  }

  showSaveAllFeedback(added);
};

const saveCurrentTab = async () => {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];

  if (!tab?.id || !tab.url) {
    return;
  }

  const title = tab.title ?? tab.url;
  const url = tab.url;

  const savedItem = {
    id: Date.now().toString(),
    url,
    title,
    favicon: tab.favIconUrl ?? "",
    savedAt: Date.now(),
    tags: [...selectedTags],
    snoozedUntil: null
  };

  void (async () => {
    const summary = await getSummary(title, url);
    if (summary == null) {
      return;
    }

    const tabsFromStorage = await getAllSavedTabs();
    const existing = tabsFromStorage.find((item) => item.id === savedItem.id);
    if (!existing) {
      return;
    }

    await setSavedTabItem({ ...existing, summary });
    await renderSavedTabs();
  })();

  await setSavedTabItem(savedItem);
  await renderSavedTabs();
  selectedTags = new Set();
  renderTagSelector();
  await chrome.tabs.remove(tab.id);
};

document.addEventListener("DOMContentLoaded", async () => {
  saveTabButton = document.getElementById("save-tab-button");
  saveAllTabsButton = document.getElementById("save-all-tabs-button");
  savedList = document.getElementById("saved-list");
  savedCount = document.getElementById("saved-count");
  saveActionFeedback = document.getElementById("save-action-feedback");
  searchInput = document.getElementById("search-input");
  tagSelector = document.getElementById("tag-selector");
  tagFilters = document.getElementById("tag-filters");
  exportCsvButton = document.getElementById("export-csv-button");
  settingsButton = document.getElementById("settings-button");

  settingsButton.addEventListener("click", async () => {
    await chrome.runtime.openOptionsPage();
  });

  searchInput.addEventListener("input", () => {
    renderSavedListFromSnapshot();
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

  const { tabInboxSettings: raw, savedTabs: _savedTabsLegacy } =
    await chrome.storage.local.get(["tabInboxSettings", "savedTabs"]);
  const mergedSettings = { ...DEFAULT_SETTINGS, ...(raw || {}) };
  tabInboxSettings = mergedSettings;
  allTags = buildAllTags(mergedSettings);

  renderTagSelector();
  renderTagFilters();

  await renderSavedTabs(mergedSettings);

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !Object.prototype.hasOwnProperty.call(changes, "tabInboxSettings")) {
      return;
    }

    void (async () => {
      tabInboxSettings = await loadTabInboxSettings();
      allTags = buildAllTags(tabInboxSettings);

      const validIds = new Set(allTags.map((t) => t.id));

      if (activeTagFilter !== "All" && !validIds.has(activeTagFilter)) {
        activeTagFilter = "All";
      }

      selectedTags = new Set(
        [...selectedTags].filter((id) => validIds.has(id))
      );

      renderTagSelector();
      renderTagFilters();
      renderSavedListFromSnapshot(tabInboxSettings);
    })();
  });

  if (tabInboxSettings.badgeEnabled) {
    await chrome.action.setBadgeText({ text: "" });
  }
});
