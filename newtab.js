import {
  getAllSavedTabs,
  removeSavedTabItem,
  setSavedTabItem
} from "./storage.js";
import {
  APPEARANCE_FEEL_OPTIONS,
  WORKSPACE_LAYOUT_OPTIONS,
  applyAppearanceToDocument,
  readSettings
} from "./settings-store.js";
import {
  buildAllTags,
  createChipButton,
  createSavedItemCard,
  filterSavedTabsByQuery,
  filterSavedTabsByTag,
  getRelativeSavedMeta,
  getSnoozeTimestamp,
  sortSavedTabsForDisplay
} from "./inbox-ui.js";

let searchInput;
let tagFilters;
let savedList;
let countValue;
let staleCountValue;
let snoozedCountValue;
let subtitle;
let feelLabel;
let layoutCaption;
let settingsButton;
let exportButton;

let tabInboxSettings = null;
let allTags = [];
let savedTabsSnapshot = [];
let activeTagFilter = "All";
let openSnoozeMenuItemId = null;

const hasSavedTabStorageChange = (changes) =>
  Object.keys(changes).some(
    (key) => key === "savedTabs" || key.startsWith("tab_")
  );

const openSavedTab = async (url) => {
  await chrome.tabs.create({ url });
};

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
  const rows = ["id,title,url,savedAt,tags,summary"];

  for (const item of items) {
    rows.push(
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

  const blob = new Blob([rows.join("\n")], {
    type: "text/csv;charset=utf-8"
  });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = "tab-inbox-export.csv";
  anchor.click();
  URL.revokeObjectURL(objectUrl);
};

const sanitizeActiveFilter = () => {
  const validIds = new Set(allTags.map((tag) => tag.id));
  if (activeTagFilter !== "All" && !validIds.has(activeTagFilter)) {
    activeTagFilter = "All";
  }
};

const renderTagFilters = () => {
  tagFilters.replaceChildren();
  tagFilters.append(
    createChipButton({
      label: "All",
      isSelected: activeTagFilter === "All",
      onClick: () => {
        activeTagFilter = "All";
        renderTagFilters();
        renderSavedList();
      }
    })
  );

  for (const tag of allTags) {
    tagFilters.append(
      createChipButton({
        label: tag.label,
        isSelected: activeTagFilter === tag.id,
        tint: tag.color,
        onClick: () => {
          activeTagFilter = tag.id;
          renderTagFilters();
          renderSavedList();
        }
      })
    );
  }
};

const getVisibleItems = () => {
  const filteredByTag = filterSavedTabsByTag(savedTabsSnapshot, activeTagFilter);
  const filteredByQuery = filterSavedTabsByQuery(filteredByTag, searchInput.value);
  return sortSavedTabsForDisplay(filteredByQuery);
};

const updateMetrics = () => {
  countValue.textContent = String(savedTabsSnapshot.length);

  const snoozedCount = savedTabsSnapshot.filter(
    (item) => item.snoozedUntil && item.snoozedUntil > Date.now()
  ).length;
  snoozedCountValue.textContent = String(snoozedCount);

  const staleCount = savedTabsSnapshot.filter((item) => {
    if (item.snoozedUntil && item.snoozedUntil > Date.now()) {
      return false;
    }

    return getRelativeSavedMeta(item.savedAt, tabInboxSettings).tone === "stale";
  }).length;
  staleCountValue.textContent = String(staleCount);

  const feelOption = APPEARANCE_FEEL_OPTIONS.find(
    (option) => option.value === tabInboxSettings.appearanceFeel
  );
  const layoutOption = WORKSPACE_LAYOUT_OPTIONS.find(
    (option) => option.value === tabInboxSettings.workspaceLayout
  );
  feelLabel.textContent = `${feelOption?.label ?? "Balanced"} · ${layoutOption?.label ?? "Focus"}`;
  layoutCaption.textContent =
    tabInboxSettings.workspaceLayout === "dashboard"
      ? "Dashboard layout keeps context cards visible alongside the queue."
      : "Focus layout gives the queue more room while keeping guidance nearby.";

  subtitle.textContent = `${new Date().toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric"
  })} · ${savedTabsSnapshot.length} tabs waiting to be revisited.`;
};

const renderSavedList = () => {
  savedList.replaceChildren();
  updateMetrics();

  if (savedTabsSnapshot.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "empty-state";
    emptyState.textContent =
      "Your inbox is clear. Save tabs from the popup and they’ll show up here with context.";
    savedList.append(emptyState);
    return;
  }

  const visibleItems = getVisibleItems();
  if (visibleItems.length === 0) {
    const emptyState = document.createElement("p");
    emptyState.className = "empty-state";
    emptyState.textContent =
      "No saved tabs match this search or filter right now.";
    savedList.append(emptyState);
    return;
  }

  for (const item of visibleItems) {
    savedList.append(
      createSavedItemCard(item, {
        settings: tabInboxSettings,
        allTags,
        variant: "workspace",
        isSnoozeMenuOpen: openSnoozeMenuItemId === item.id,
        onOpen: openSavedTab,
        onDelete: async (itemId) => {
          await removeSavedTabItem(itemId);
          openSnoozeMenuItemId = null;
          await refreshWorkspace();
        },
        onToggleSnooze: (itemId) => {
          openSnoozeMenuItemId =
            openSnoozeMenuItemId === itemId ? null : itemId;
          renderSavedList();
        },
        onSelectSnooze: async (itemId, option) => {
          const items = await getAllSavedTabs();
          const existing = items.find((entry) => entry.id === itemId);
          if (!existing) {
            return;
          }

          const when = getSnoozeTimestamp(option);
          await setSavedTabItem({ ...existing, snoozedUntil: when });
          await chrome.alarms.create(`snooze_${itemId}`, { when });
          openSnoozeMenuItemId = null;
          await refreshWorkspace();
        }
      })
    );
  }
};

const refreshWorkspace = async () => {
  tabInboxSettings = await readSettings();
  applyAppearanceToDocument(document, tabInboxSettings);
  allTags = buildAllTags(tabInboxSettings);
  sanitizeActiveFilter();
  savedTabsSnapshot = await getAllSavedTabs();
  renderTagFilters();
  renderSavedList();
};

document.addEventListener("DOMContentLoaded", async () => {
  searchInput = document.getElementById("workspace-search-input");
  tagFilters = document.getElementById("workspace-tag-filters");
  savedList = document.getElementById("workspace-saved-list");
  countValue = document.getElementById("workspace-count");
  staleCountValue = document.getElementById("workspace-stale-count");
  snoozedCountValue = document.getElementById("workspace-snoozed-count");
  subtitle = document.getElementById("workspace-subtitle");
  feelLabel = document.getElementById("workspace-feel-label");
  layoutCaption = document.getElementById("workspace-layout-caption");
  settingsButton = document.getElementById("workspace-settings-button");
  exportButton = document.getElementById("workspace-export-button");

  await refreshWorkspace();

  searchInput.addEventListener("input", () => {
    renderSavedList();
  });

  settingsButton.addEventListener("click", async () => {
    await chrome.runtime.openOptionsPage();
  });

  exportButton.addEventListener("click", async () => {
    await exportSavedTabsAsCsv();
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && Object.prototype.hasOwnProperty.call(changes, "tabInboxSettings")) {
      void refreshWorkspace();
      return;
    }

    if ((areaName === "local" || areaName === "sync") && hasSavedTabStorageChange(changes)) {
      void refreshWorkspace();
    }
  });
});
