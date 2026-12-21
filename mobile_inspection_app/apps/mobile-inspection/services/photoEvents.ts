/**
 * Photo Events
 *
 * Simple event emitter for photo status updates.
 * Allows screens to subscribe to changes without polling.
 */

type PhotoEventListener = (photoId: string) => void;

const listeners = new Set<PhotoEventListener>();

/**
 * Subscribe to photo status changes
 * @returns Unsubscribe function
 */
export function onPhotoStatusChange(listener: PhotoEventListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Emit a photo status change event
 */
export function emitPhotoStatusChange(photoId: string): void {
  listeners.forEach((listener) => {
    try {
      listener(photoId);
    } catch (error) {
      console.error("[photoEvents] Listener error:", error);
    }
  });
}
