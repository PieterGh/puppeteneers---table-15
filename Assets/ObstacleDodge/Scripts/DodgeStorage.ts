/**
 * Saved best scores for the dodge games (kept between sessions).
 * Pure data: no scene objects, no UI.
 */

const BEST_KEY = "dodgeBestScore"
/** Best survival time in Tomato Dodge, in tenths of a second. */
const BEST_TIME_KEY = "dodgeBestTomatoTime"

function readInt(key: string): number {
  try {
    return global.persistentStorageSystem.store.getInt(key) || 0
  } catch (e) {
    return 0
  }
}

function writeInt(key: string, value: number) {
  try {
    global.persistentStorageSystem.store.putInt(key, value)
  } catch (e) {
    print("[Dodge] could not save " + key + ": " + e)
  }
}

/** Best Obstacle Dodge score. */
export const loadBestScore = (): number => readInt(BEST_KEY)
export const saveBestScore = (value: number) => writeInt(BEST_KEY, value)

/** Best Tomato Dodge survival time, in tenths of a second. */
export const loadBestTime = (): number => readInt(BEST_TIME_KEY)
export const saveBestTime = (tenths: number) => writeInt(BEST_TIME_KEY, tenths)
