import { guideToPhotoCrop } from "../utils/scanCrop";

describe("guideToPhotoCrop", () => {
  it("scales the guide plus a 10% vertical margin when aspect ratios match", () => {
    expect(
      guideToPhotoCrop(
        { x: 50, y: 100, width: 200, height: 50 },
        { width: 300, height: 400 },
        { width: 3000, height: 4000 },
      ),
    ).toEqual({ startX: 500, startY: 950, endX: 2500, endY: 1550 });
  });

  it("accounts for the photo edges the cover preview hides", () => {
    // A 3:4 photo covering a tall 300×600 view: scale 0.15, so the photo is
    // 450 wide on screen and 75 is hidden on each side.
    expect(
      guideToPhotoCrop(
        { x: 50, y: 250, width: 200, height: 100 },
        { width: 300, height: 600 },
        { width: 3000, height: 4000 },
      ),
    ).toEqual({ startX: 833, startY: 1600, endX: 2167, endY: 2400 });
  });

  it("clamps the margin to the photo bounds", () => {
    expect(
      guideToPhotoCrop(
        { x: 0, y: 0, width: 300, height: 50 },
        { width: 300, height: 400 },
        { width: 3000, height: 4000 },
      ),
    ).toEqual({ startX: 0, startY: 0, endX: 3000, endY: 550 });
  });

  it("returns null when a size is unknown", () => {
    expect(
      guideToPhotoCrop(
        { x: 0, y: 0, width: 100, height: 50 },
        { width: 0, height: 0 },
        { width: 3000, height: 4000 },
      ),
    ).toBeNull();
  });
});
