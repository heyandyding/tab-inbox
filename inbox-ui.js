import { BUILT_IN_TAGS, canGenerateAiSummaries } from "./settings-store.js";

export const SNOOZE_OPTIONS = [
  { label: "In 1 hour", value: "1h" },
  { label: "In 3 hours", value: "3h" },
  { label: "Tomorrow · 9am", value: "tomorrow-9am" },
  { label: "In 2 days", value: "2d" }
];

const LEGACY_LABEL_TO_ID = {
  "Read Later": "read-later",
  Research: "research",
  Watch: "watch",
  Build: "build"
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const MS_PER_HOUR = 1000 * 60 * 60;

export const buildAllTags = (settings) => [
  ...BUILT_IN_TAGS,
  ...(Array.isArray(settings?.customTags) ? settings.customTags : [])
];

export const itemHasTag = (item, tagId) => {
  const tags = Array.isArray(item.tags) ? item.tags : [];
  if (tags.includes(tagId)) {
    return true;
  }

  return Object.entries(LEGACY_LABEL_TO_ID).some(
    ([legacyLabel, normalizedId]) =>
      normalizedId === tagId && tags.includes(legacyLabel)
  );
};

export const filterSavedTabsByQuery = (tabs, rawQuery) => {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return tabs;
  }

  return tabs.filter((item) => {
    const haystacks = [
      item.title,
      item.url,
      item.summary,
      ...(Array.isArray(item.tags) ? item.tags : [])
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return haystacks.includes(query);
  });
};

export const filterSavedTabsByTag = (tabs, activeTagFilter) => {
  if (activeTagFilter === "All") {
    return tabs;
  }

  return tabs.filter((item) => itemHasTag(item, activeTagFilter));
};

export const sortSavedTabsForDisplay = (tabs) =>
  [...tabs].sort((left, right) => {
    const leftSnoozed = left.snoozedUntil && left.snoozedUntil > Date.now();
    const rightSnoozed = right.snoozedUntil && right.snoozedUntil > Date.now();

    if (leftSnoozed !== rightSnoozed) {
      return leftSnoozed ? 1 : -1;
    }

    return (right.savedAt || 0) - (left.savedAt || 0);
  });

const resolveTagForDisplay = (allTags, tagIdOrLegacy) => {
  const allKnownTags = Array.isArray(allTags) ? allTags : [];
  const byId = allKnownTags.find((tag) => tag.id === tagIdOrLegacy);
  if (byId) {
    return { label: byId.label, color: byId.color, textColor: "#ffffff" };
  }

  const byBuiltInLabel = BUILT_IN_TAGS.find((tag) => tag.label === tagIdOrLegacy);
  if (byBuiltInLabel) {
    return {
      label: byBuiltInLabel.label,
      color: byBuiltInLabel.color,
      textColor: "#ffffff"
    };
  }

  const byCustomLabel = allKnownTags.find((tag) => tag.label === tagIdOrLegacy);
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
    textColor: "#475569"
  };
};

export const createChipButton = ({
  label,
  isSelected,
  onClick,
  tint,
  tone = "neutral",
  className = ""
}) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `chip-button ${className}`.trim();
  button.textContent = label;
  button.dataset.tone = tone;
  button.dataset.selected = isSelected ? "true" : "false";

  if (tint) {
    button.style.setProperty("--chip-tint", tint);
  }

  button.addEventListener("click", onClick);
  return button;
};

export const createTagPill = (tagIdOrLegacy, allTags) => {
  const resolved = resolveTagForDisplay(allTags, tagIdOrLegacy);
  const pill = document.createElement("span");
  pill.className = "tag-pill";
  pill.textContent = resolved.label;
  pill.style.setProperty("--tag-pill-bg", resolved.color);
  pill.style.setProperty("--tag-pill-color", resolved.textColor);
  return pill;
};

export const getSnoozeTimestamp = (option) => {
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

export const formatSnoozedUntil = (timestamp) =>
  new Date(timestamp).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });

export const getRelativeSavedMeta = (savedAt, settings) => {
  const amber = Math.max(0, Number(settings?.amberThresholdDays) || 0);
  const red = Math.max(amber, Number(settings?.redThresholdDays) || amber);
  const elapsedMs = Math.max(Date.now() - savedAt, 0);
  const minutes = Math.floor(elapsedMs / (1000 * 60));
  const hours = Math.floor(elapsedMs / (1000 * 60 * 60));
  const days = Math.floor(elapsedMs / MS_PER_DAY);

  let label = "0m ago";
  if (days > 0) {
    label = `${days}d ago`;
  } else if (hours > 0) {
    label = `${hours}h ago`;
  } else if (minutes > 0) {
    label = `${minutes}m ago`;
  }

  if (days < amber) {
    return { label, tone: "fresh" };
  }

  if (days <= red) {
    return { label, tone: "warm" };
  }

  return { label, tone: "stale" };
};

const getHostLabel = (rawUrl) => {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return rawUrl;
  }
};

const getSummaryFallback = (item, settings) => {
  if (item.summaryStatus === "pending") {
    return {
      text: "Generating AI summary…",
      state: "pending"
    };
  }

  if (canGenerateAiSummaries(settings)) {
    return {
      text: "No AI summary stored yet.",
      state: "empty"
    };
  }

  return {
    text: "Add a Claude API key in Settings to generate summaries.",
    state: "unavailable"
  };
};

export const createSavedItemCard = (
  item,
  {
    settings,
    allTags,
    variant = "popup",
    onOpen,
    onDelete,
    onToggleSnooze,
    onSelectSnooze,
    isSnoozeMenuOpen = false
  }
) => {
  const card = document.createElement("article");
  card.className = `saved-card saved-card--${variant}`;

  const topRow = document.createElement("div");
  topRow.className = "saved-card__top";

  const faviconWrap = document.createElement("div");
  faviconWrap.className = "saved-card__favicon";

  if (item.favicon) {
    const favicon = document.createElement("img");
    favicon.src = item.favicon;
    favicon.alt = "";
    favicon.width = 18;
    favicon.height = 18;
    faviconWrap.append(favicon);
  } else {
    faviconWrap.textContent = (item.title || item.url || "T").slice(0, 1).toUpperCase();
  }

  const heading = document.createElement("div");
  heading.className = "saved-card__heading";

  const title = document.createElement("a");
  title.href = item.url;
  title.className = "saved-card__title";
  title.textContent = item.title || item.url;
  title.addEventListener("click", async (event) => {
    event.preventDefault();
    await onOpen(item.url);
  });

  const host = document.createElement("p");
  host.className = "saved-card__host";
  host.textContent = getHostLabel(item.url ?? "");

  heading.append(title, host);

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "icon-button icon-button--danger";
  deleteButton.textContent = "×";
  deleteButton.setAttribute("aria-label", `Delete ${item.title || item.url}`);
  deleteButton.addEventListener("click", async () => {
    await onDelete(item.id);
  });

  topRow.append(faviconWrap, heading, deleteButton);

  const summary = document.createElement("p");
  summary.className = "saved-card__summary";
  if (item.summary) {
    summary.textContent = item.summary;
    summary.dataset.state = "ready";
  } else {
    const fallback = getSummaryFallback(item, settings);
    summary.textContent = fallback.text;
    summary.dataset.state = fallback.state;
  }

  const metaRow = document.createElement("div");
  metaRow.className = "saved-card__meta";

  const statusPill = document.createElement("span");
  statusPill.className = "status-pill";

  if (item.snoozedUntil && item.snoozedUntil > Date.now()) {
    statusPill.dataset.tone = "warm";
    statusPill.textContent = `Snoozed until ${formatSnoozedUntil(item.snoozedUntil)}`;
  } else {
    const relativeMeta = getRelativeSavedMeta(item.savedAt, settings);
    statusPill.dataset.tone = relativeMeta.tone;
    statusPill.textContent = relativeMeta.label;
  }

  const savedDate = document.createElement("span");
  savedDate.className = "saved-card__saved-date";
  savedDate.textContent = new Date(item.savedAt).toLocaleDateString([], {
    month: "short",
    day: "numeric"
  });

  metaRow.append(statusPill, savedDate);

  const tags = Array.isArray(item.tags) ? item.tags : [];
  let tagRow;
  if (tags.length > 0) {
    tagRow = document.createElement("div");
    tagRow.className = "saved-card__tags";
    for (const tag of tags) {
      tagRow.append(createTagPill(tag, allTags));
    }
  }

  const actionRow = document.createElement("div");
  actionRow.className = "saved-card__actions";

  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.className = "chip-button chip-button--plain";
  openButton.textContent = "Open";
  openButton.addEventListener("click", async () => {
    await onOpen(item.url);
  });

  const snoozeButton = document.createElement("button");
  snoozeButton.type = "button";
  snoozeButton.className = "chip-button chip-button--plain";
  snoozeButton.textContent = isSnoozeMenuOpen ? "Hide snooze" : "Snooze";
  snoozeButton.addEventListener("click", () => {
    onToggleSnooze(item.id);
  });

  actionRow.append(openButton, snoozeButton);

  const snoozeMenu = document.createElement("div");
  snoozeMenu.className = "snooze-menu";
  snoozeMenu.hidden = !isSnoozeMenuOpen;

  for (const option of SNOOZE_OPTIONS) {
    const optionButton = document.createElement("button");
    optionButton.type = "button";
    optionButton.className = "menu-button";
    optionButton.textContent = option.label;
    optionButton.addEventListener("click", async () => {
      await onSelectSnooze(item.id, option.value);
    });
    snoozeMenu.append(optionButton);
  }

  card.append(topRow, summary, metaRow);
  if (tagRow) {
    card.append(tagRow);
  }
  card.append(actionRow, snoozeMenu);

  return card;
};
