import { describe, expect, it } from "vitest";
import { encodePgm, flattenBackground, planBands, removePictures, type GrayImage } from "./slipImage";

function paint(width: number, height: number, paper: number, boxes: Array<[number, number, number, number, number]>) {
  const gray = new Uint8Array(width * height).fill(paper);
  for (const [x, y, w, h, level] of boxes) {
    for (let row = y; row < y + h; row += 1) gray.fill(level, row * width + x, row * width + x + w);
  }
  return gray;
}

const at = (image: GrayImage, x: number, y: number) => image.data[y * image.width + x];

describe("slip image preparation", () => {
  it("turns light, tinted and dark slips into dark text on white paper", () => {
    for (const [paper, ink] of [
      [255, 30],
      [225, 40],
      [24, 240],
    ]) {
      const image = flattenBackground(paint(400, 200, paper, [[60, 90, 200, 6, ink]]), 400, 200);
      expect(at(image, 10, 10)).toBe(255);
      expect(at(image, 100, 92)).toBeLessThan(40);
    }
  });

  it("removes logos but keeps lines of text", () => {
    const image: GrayImage = {
      data: paint(720, 600, 255, [
        [40, 100, 70, 70, 60],
        [150, 110, 300, 26, 0],
      ]),
      width: 720,
      height: 600,
    };
    expect(removePictures(image)).toBe(1);
    expect(at(image, 70, 130)).toBe(255);
    expect(at(image, 200, 120)).toBe(0);
  });

  it("cuts between lines and never through one", () => {
    const lines: Array<[number, number, number, number, number]> = [60, 120, 180, 240].map((y) => [40, y, 300, 24, 0]);
    const image: GrayImage = { data: paint(400, 400, 255, lines), width: 400, height: 400 };
    const bands = planBands(image, 2);
    expect(bands).toHaveLength(2);
    expect(bands[0][0]).toBe(50);
    expect(bands[0][1]).toBe(bands[1][0]);
    expect(bands[0][1]).toBeGreaterThan(144);
    expect(bands[0][1]).toBeLessThanOrEqual(180);
    expect(bands[1][1]).toBe(274);
    expect(planBands(image, 1)).toEqual([[50, 274]]);
  });

  it("does not split a slip with a single block of text", () => {
    const image: GrayImage = { data: paint(400, 300, 255, [[40, 100, 300, 60, 0]]), width: 400, height: 300 };
    expect(planBands(image, 2)).toHaveLength(1);
  });

  it("encodes the chosen rows as a PGM picture", async () => {
    const image: GrayImage = { data: Uint8Array.from([1, 2, 3, 4, 5, 6]), width: 2, height: 3 };
    const bytes = new Uint8Array(await encodePgm(image, 1, 3).arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 11))).toBe("P5\n2 2\n255\n");
    expect([...bytes.slice(11)]).toEqual([3, 4, 5, 6]);
  });
});
