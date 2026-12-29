const SHARE_CACHE = "slip-share-target-v1";
const SHARE_INDEX_URL = "/__shared_slips_index__.json";

interface SharedManifestEntry {
  key: string;
  name: string;
  type: string;
}

export async function consumeSharedSlipsFromCache(): Promise<File[]> {
  if (typeof caches === "undefined") {
    return [];
  }

  const files: File[] = [];
  try {
    const cache = await caches.open(SHARE_CACHE);
    const indexResponse = await cache.match(SHARE_INDEX_URL);
    if (!indexResponse) {
      return [];
    }

    const entries = (await indexResponse.json()) as SharedManifestEntry[];
    for (const entry of entries) {
      const response = await cache.match(entry.key);
      if (!response) continue;
      const blob = await response.blob();
      files.push(
        new File([blob], entry.name || "shared-slip.png", {
          type: entry.type || blob.type || "image/png",
        })
      );
      await cache.delete(entry.key);
    }

    await cache.delete(SHARE_INDEX_URL);
    await caches.delete(SHARE_CACHE);
  } catch {
    // Ignore cache read failures cleanly
  }

  return files;
}
