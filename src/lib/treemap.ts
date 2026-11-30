export interface TreemapInput<T> {
  id: string;
  value: number;
  data: T;
}

export interface TreemapRect<T> {
  id: string;
  value: number;
  data: T;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function worstRatio(row: number[], sideLength: number): number {
  if (row.length === 0 || sideLength <= 0) return Infinity;
  let sum = 0;
  let min = Infinity;
  let max = 0;
  for (const area of row) {
    sum += area;
    if (area < min) min = area;
    if (area > max) max = area;
  }
  if (min <= 0 || sum <= 0) return Infinity;
  const s2 = sideLength * sideLength;
  const sum2 = sum * sum;
  return Math.max((s2 * max) / sum2, sum2 / (s2 * min));
}

/**
 * Pure squarified treemap layout algorithm returning exact bounding rectangles.
 */
export function computeSquarifiedTreemap<T>(
  items: TreemapInput<T>[],
  width: number,
  height: number
): TreemapRect<T>[] {
  if (width <= 0 || height <= 0 || items.length === 0) return [];

  const positive = items
    .map((item) => ({ ...item, value: Math.max(item.value, 1) }))
    .sort((a, b) => b.value - a.value);

  const totalValue = positive.reduce((acc, item) => acc + item.value, 0);
  if (totalValue <= 0) return [];

  const totalArea = width * height;
  const scaled = positive.map((item) => ({
    item,
    area: (item.value / totalValue) * totalArea,
  }));

  const results: TreemapRect<T>[] = [];
  let remainingBox: Box = { x: 0, y: 0, width, height };
  let row: typeof scaled = [];

  const layoutRow = (currentRow: typeof scaled, box: Box): Box => {
    const rowArea = currentRow.reduce((acc, r) => acc + r.area, 0);
    if (rowArea <= 0 || box.width <= 0 || box.height <= 0) return box;

    if (box.width >= box.height) {
      const stripW = rowArea / box.height;
      let cursorY = box.y;
      for (const entry of currentRow) {
        const h = entry.area / stripW;
        results.push({
          id: entry.item.id,
          value: entry.item.value,
          data: entry.item.data,
          x: box.x,
          y: cursorY,
          width: stripW,
          height: h,
        });
        cursorY += h;
      }
      return {
        x: box.x + stripW,
        y: box.y,
        width: Math.max(0, box.width - stripW),
        height: box.height,
      };
    } else {
      const stripH = rowArea / box.width;
      let cursorX = box.x;
      for (const entry of currentRow) {
        const w = entry.area / stripH;
        results.push({
          id: entry.item.id,
          value: entry.item.value,
          data: entry.item.data,
          x: cursorX,
          y: box.y,
          width: w,
          height: stripH,
        });
        cursorX += w;
      }
      return {
        x: box.x,
        y: box.y + stripH,
        width: box.width,
        height: Math.max(0, box.height - stripH),
      };
    }
  };

  for (const entry of scaled) {
    const shortSide = Math.min(remainingBox.width, remainingBox.height);
    if (shortSide <= 0) break;

    const currentAreas = row.map((r) => r.area);
    const withNext = [...currentAreas, entry.area];
    if (row.length === 0 || worstRatio(withNext, shortSide) <= worstRatio(currentAreas, shortSide)) {
      row.push(entry);
    } else {
      remainingBox = layoutRow(row, remainingBox);
      row = [entry];
    }
  }

  if (row.length > 0) {
    layoutRow(row, remainingBox);
  }

  return results;
}
