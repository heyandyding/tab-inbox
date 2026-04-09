const TAB_PREFIX = "tab_";
const LEGACY_SAVED_TABS_KEY = "savedTabs";

let cachedWritableArea = null;

export function tabStorageKey(itemId) {
  return `${TAB_PREFIX}${itemId}`;
}

async function getWritableStorageArea() {
  if (cachedWritableArea) {
    return cachedWritableArea;
  }

  try {
    await chrome.storage.sync.set({ __tab_inbox_probe__: true });
    await chrome.storage.sync.remove("__tab_inbox_probe__");
    cachedWritableArea = chrome.storage.sync;
  } catch {
    cachedWritableArea = chrome.storage.local;
  }

  return cachedWritableArea;
}

export async function migrateLegacySavedTabsArray() {
  const { [LEGACY_SAVED_TABS_KEY]: legacy } = await chrome.storage.local.get(
    LEGACY_SAVED_TABS_KEY
  );

  if (!Array.isArray(legacy) || legacy.length === 0) {
    return;
  }

  const area = await getWritableStorageArea();
  const batch = {};

  for (const item of legacy) {
    if (item?.id) {
      batch[tabStorageKey(item.id)] = item;
    }
  }

  try {
    await area.set(batch);
    await chrome.storage.local.remove(LEGACY_SAVED_TABS_KEY);
  } catch {
    try {
      cachedWritableArea = chrome.storage.local;
      await chrome.storage.local.set(batch);
      await chrome.storage.local.remove(LEGACY_SAVED_TABS_KEY);
    } catch {
      // leave legacy in place if migration fails
    }
  }
}

async function setWithSyncFallback(payload) {
  const area = await getWritableStorageArea();

  try {
    await area.set(payload);
  } catch {
    if (area === chrome.storage.sync) {
      cachedWritableArea = chrome.storage.local;
      await chrome.storage.local.set(payload);
    } else {
      throw new Error("Storage write failed");
    }
  }
}

export async function getAllSavedTabs() {
  await migrateLegacySavedTabsArray();
  const area = await getWritableStorageArea();
  const all = await area.get(null);
  const items = [];

  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(TAB_PREFIX) && value && typeof value === "object") {
      items.push(value);
    }
  }

  items.sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
  return items;
}

export async function setSavedTabItem(item) {
  await setWithSyncFallback({ [tabStorageKey(item.id)]: item });
}

export async function setSavedTabItemsBatch(items) {
  if (items.length === 0) {
    return;
  }

  const batch = {};

  for (const item of items) {
    batch[tabStorageKey(item.id)] = item;
  }

  await setWithSyncFallback(batch);
}

export async function removeSavedTabItem(id) {
  const key = tabStorageKey(id);
  const area = await getWritableStorageArea();

  try {
    await area.remove(key);
  } catch {
    if (area === chrome.storage.sync) {
      cachedWritableArea = chrome.storage.local;
      await chrome.storage.local.remove(key);
    }
  }
}
