import { DEFAULT_SETTINGS } from "./settings-defaults.js";

export const SETTINGS_KEY = "tabInboxSettings";

export const BUILT_IN_TAGS = [
  { id: "read-later", label: "Read Later", color: "#4F7CFF" },
  { id: "research", label: "Research", color: "#8B5CF6" },
  { id: "watch", label: "Watch", color: "#F59E0B" },
  { id: "build", label: "Build", color: "#22C55E" }
];

export const TAG_COLOR_PALETTE = [
  "#4F7CFF",
  "#8B5CF6",
  "#EC4899",
  "#F59E0B",
  "#14B8A6",
  "#22C55E",
  "#F97316",
  "#6366F1"
];

export const APPEARANCE_FEEL_OPTIONS = [
  { value: "balanced", label: "Balanced" },
  { value: "soft", label: "Soft" },
  { value: "contrast", label: "Contrast" }
];

export const APPEARANCE_DENSITY_OPTIONS = [
  { value: "comfortable", label: "Comfortable" },
  { value: "compact", label: "Compact" }
];

export const WORKSPACE_LAYOUT_OPTIONS = [
  { value: "focus", label: "Focus" },
  { value: "dashboard", label: "Dashboard" }
];

const isNonEmptyString = (value) =>
  typeof value === "string" && value.trim().length > 0;

const slugify = (value, fallback = "tag") => {
  const normalized = String(value ?? "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized || fallback;
};

export const normalizeCustomTag = (tag, index = 0) => {
  if (typeof tag === "string") {
    const label = tag.trim();
    if (!label) {
      return null;
    }

    return {
      id: slugify(label, `custom-tag-${index + 1}`),
      label,
      color: TAG_COLOR_PALETTE[index % TAG_COLOR_PALETTE.length]
    };
  }

  if (!tag || typeof tag !== "object") {
    return null;
  }

  const label = isNonEmptyString(tag.label)
    ? tag.label.trim()
    : isNonEmptyString(tag.id)
      ? tag.id.trim()
      : "";

  if (!label) {
    return null;
  }

  const id = isNonEmptyString(tag.id)
    ? slugify(tag.id, slugify(label, `custom-tag-${index + 1}`))
    : slugify(label, `custom-tag-${index + 1}`);

  return {
    id,
    label,
    color: isNonEmptyString(tag.color)
      ? tag.color.trim()
      : TAG_COLOR_PALETTE[index % TAG_COLOR_PALETTE.length]
  };
};

export const normalizeSettings = (rawSettings = {}) => {
  const merged = { ...DEFAULT_SETTINGS, ...(rawSettings || {}) };
  const usedIds = new Set(BUILT_IN_TAGS.map((tag) => tag.id));
  const customTags = [];
  const sourceTags = Array.isArray(merged.customTags) ? merged.customTags : [];

  for (const [index, tag] of sourceTags.entries()) {
    const normalized = normalizeCustomTag(tag, index);
    if (!normalized) {
      continue;
    }

    let candidateId = normalized.id;
    let suffix = 2;

    while (usedIds.has(candidateId)) {
      candidateId = `${normalized.id}-${suffix}`;
      suffix += 1;
    }

    usedIds.add(candidateId);
    customTags.push({ ...normalized, id: candidateId });
  }

  const appearanceFeel = APPEARANCE_FEEL_OPTIONS.some(
    (option) => option.value === merged.appearanceFeel
  )
    ? merged.appearanceFeel
    : DEFAULT_SETTINGS.appearanceFeel;

  const appearanceDensity = APPEARANCE_DENSITY_OPTIONS.some(
    (option) => option.value === merged.appearanceDensity
  )
    ? merged.appearanceDensity
    : merged.compactView
      ? "compact"
      : DEFAULT_SETTINGS.appearanceDensity;

  const workspaceLayout = WORKSPACE_LAYOUT_OPTIONS.some(
    (option) => option.value === merged.workspaceLayout
  )
    ? merged.workspaceLayout
    : DEFAULT_SETTINGS.workspaceLayout;

  const notificationTime = ["morning", "afternoon", "evening"].includes(
    merged.notificationTime
  )
    ? merged.notificationTime
    : DEFAULT_SETTINGS.notificationTime;

  const amberThresholdDays = Math.max(
    0,
    Number.parseInt(merged.amberThresholdDays, 10) || 0
  );

  const redThresholdDays = Math.max(
    amberThresholdDays,
    Number.parseInt(merged.redThresholdDays, 10) || amberThresholdDays
  );

  return {
    ...DEFAULT_SETTINGS,
    ...merged,
    dailyReminderEnabled: Boolean(merged.dailyReminderEnabled),
    notificationEnabled: Boolean(merged.notificationEnabled),
    notificationTime,
    badgeEnabled: Boolean(merged.badgeEnabled),
    compactView: Boolean(merged.compactView),
    amberThresholdDays,
    redThresholdDays,
    customTags,
    appearanceFeel,
    appearanceDensity,
    workspaceLayout,
    anthropicApiKey: isNonEmptyString(merged.anthropicApiKey)
      ? merged.anthropicApiKey.trim()
      : ""
  };
};

export const canGenerateAiSummaries = (settings) =>
  Boolean(normalizeSettings(settings).anthropicApiKey);

export const applyAppearanceToDocument = (doc, settings) => {
  const normalized = normalizeSettings(settings);
  doc.body.dataset.feel = normalized.appearanceFeel;
  doc.body.dataset.density = normalized.appearanceDensity;
  doc.body.dataset.workspaceLayout = normalized.workspaceLayout;
  doc.body.dataset.compactView = normalized.compactView ? "true" : "false";
};

export const readSettings = async () => {
  const { [SETTINGS_KEY]: raw } = await chrome.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(raw);
};

export const writeSettings = async (settings) => {
  const normalized = normalizeSettings(settings);
  await chrome.storage.local.set({ [SETTINGS_KEY]: normalized });
  return normalized;
};
