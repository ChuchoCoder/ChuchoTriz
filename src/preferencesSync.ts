import { readSyncSnapshot, writeSyncSnapshot } from "./chromeSyncSnapshot";
import { copiedPreference, requestPreferenceWrite, validatePreferences } from "./preferencesStorage";
import { getMatchingStorage } from "./storageSelection";

export async function backupPreferences() {
  const values = await getMatchingStorage(chrome.storage.local, copiedPreference);
  const selected = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== null));
  await writeSyncSnapshot("preferences", validatePreferences(selected));
}

export async function restorePreferences() {
  await requestPreferenceWrite({ type: "preferences:restore", snapshot: await readSyncSnapshot("preferences") });
}
