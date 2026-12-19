/** A lazy chunk could not be fetched — usually a new deploy replaced the old files. */
export function isChunkLoadError(error: Error): boolean {
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError/i.test(`${error.name} ${error.message}`);
}
