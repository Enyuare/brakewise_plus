export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Size {
  x: number;
  y: number;
}

export interface CropBounds {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

// Extra room around the on-screen guide, as a fraction of its size per side.
// By default 10% above and below, so text touching the top or bottom edge
// isn't cut off, and the sides match the guide exactly.
export interface CropMargin {
  x: number;
  y: number;
}

const DEFAULT_MARGIN: CropMargin = { x: 0, y: 0.1 };

/**
 * Map the on-screen scan guide onto photo pixels. The camera preview fills
 * its view in "cover" mode (scaled to fill, centered, overflow cropped), so
 * the same transform maps view points onto the photo. Expects an upright
 * photo. Returns null when either size is unknown.
 */
export function guideToPhotoCrop(
  guide: Rect,
  view: Size,
  photo: Size,
  margin: CropMargin = DEFAULT_MARGIN,
): CropBounds | null {
  if (!view.width || !view.height || !photo.width || !photo.height) {
    return null;
  }

  const scale = Math.max(view.width / photo.width, view.height / photo.height);
  const offsetX = (photo.width * scale - view.width) / 2;
  const offsetY = (photo.height * scale - view.height) / 2;
  const marginX = guide.width * margin.x;
  const marginY = guide.height * margin.y;

  const toPhotoX = (x: number) =>
    Math.min(photo.width, Math.max(0, Math.round((x + offsetX) / scale)));
  const toPhotoY = (y: number) =>
    Math.min(photo.height, Math.max(0, Math.round((y + offsetY) / scale)));

  const bounds = {
    startX: toPhotoX(guide.x - marginX),
    startY: toPhotoY(guide.y - marginY),
    endX: toPhotoX(guide.x + guide.width + marginX),
    endY: toPhotoY(guide.y + guide.height + marginY),
  };
  return bounds.endX > bounds.startX && bounds.endY > bounds.startY
    ? bounds
    : null;
}
