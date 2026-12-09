/** A UTC timestamp for text layer keys, e.g. 20261209T030405. */
export function layerStamp(at: Date): string {
  return at.toISOString().replace(/[-:]/g, "").slice(0, 15);
}
