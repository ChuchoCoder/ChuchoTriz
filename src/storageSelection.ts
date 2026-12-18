/** Read values for one feature without transferring other records to a content script. */
export async function getMatchingStorage(area: chrome.storage.StorageArea, matches: (key: string) => boolean) {
  if (typeof area.getKeys === "function") {
    const keys = (await area.getKeys()).filter(matches);
    return keys.length ? area.get(keys) : {};
  }
  return Object.fromEntries(Object.entries(await area.get(null)).filter(([key]) => matches(key)));
}
