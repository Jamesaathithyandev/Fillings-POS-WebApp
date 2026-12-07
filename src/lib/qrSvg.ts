/**
 * Pure TypeScript QR Code (ISO/IEC 18004) encoder for Byte mode (Versions 1..6, EC Level M).
 * Zero external dependencies or API calls. Supports URLs up to 106 UTF-8 bytes.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: number[], ecCount: number): number[] {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Array<number>(data.length + ecCount).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i];
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

interface VersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number;
  align: number[];
}

// Error correction Level M specs for Versions 1..6 (all equal block sizes!)
const SPECS_M: VersionSpec[] = [
  { version: 1, size: 21, dataCodewords: 16, ecPerBlock: 10, blocks: 1, align: [] },
  { version: 2, size: 25, dataCodewords: 28, ecPerBlock: 16, blocks: 1, align: [6, 18] },
  { version: 3, size: 29, dataCodewords: 44, ecPerBlock: 26, blocks: 1, align: [6, 22] },
  { version: 4, size: 33, dataCodewords: 64, ecPerBlock: 18, blocks: 2, align: [6, 26] },
  { version: 5, size: 37, dataCodewords: 86, ecPerBlock: 24, blocks: 2, align: [6, 30] },
  { version: 6, size: 41, dataCodewords: 108, ecPerBlock: 16, blocks: 4, align: [6, 34] },
];

export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  // 4-bit mode + 8-bit length + bytes + 4-bit terminator fits if bytes.length + 2 <= dataCodewords
  const spec = SPECS_M.find((s) => bytes.length + 2 <= s.dataCodewords) ?? SPECS_M[SPECS_M.length - 1];
  const usableBytes = bytes.slice(0, spec.dataCodewords - 2);

  // Bit buffer
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(usableBytes.length, 8);
  for (const b of usableBytes) pushBits(b, 8);

  const totalDataBits = spec.dataCodewords * 8;
  pushBits(0, Math.min(4, totalDataBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < totalDataBits) {
    pushBits(padBytes[padIdx % 2], 8);
    padIdx++;
  }

  const dataCw: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i + b];
    dataCw.push(v);
  }

  // Split into blocks and interleave
  const blockSize = spec.dataCodewords / spec.blocks;
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = dataCw.slice(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
  }

  const allCw: number[] = [];
  for (let i = 0; i < blockSize; i++) {
    for (let b = 0; b < spec.blocks; b++) allCw.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) allCw.push(ecBlocks[b][i]);
  }

  const stream: number[] = [];
  for (const cw of allCw) {
    for (let b = 7; b >= 0; b--) stream.push((cw >> b) & 1);
  }

  const N = spec.size;
  const mod = Array.from({ length: N }, () => new Array<boolean>(N).fill(false));
  const isFunc = Array.from({ length: N }, () => new Array<boolean>(N).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < N && c >= 0 && c < N) {
      mod[r][c] = dark;
      isFunc[r][c] = true;
    }
  };

  // Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= N || c < 0 || c >= N) continue;
        const inBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        const dark = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 && (inBorder || inCenter);
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, N - 7);
  drawFinder(N - 7, 0);

  // Timing patterns
  for (let i = 8; i < N - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment pattern
  if (spec.align.length >= 2) {
    const centers = spec.align;
    for (const r0 of centers) {
      for (const c0 of centers) {
        if (isFunc[r0][c0]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(r0 + dr, c0 + dc, dist === 2 || dist === 0);
          }
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = N - 8; i < N; i++) setFunc(8, i, false);
  for (let i = N - 7; i < N; i++) setFunc(i, 8, false);
  setFunc(4 * spec.version + 9, 8, true);

  // Place data bits in zig-zag
  let bitIdx = 0;
  for (let right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((N - 1 - right) >> 1) % 2 === 0;
    for (let step = 0; step < N; step++) {
      const r = upward ? N - 1 - step : step;
      for (const c of [right, right - 1]) {
        if (!isFunc[r][c]) {
          mod[r][c] = bitIdx < stream.length ? stream[bitIdx] === 1 : false;
          bitIdx++;
        }
      }
    }
  }

  // Apply best mask 0..7
  const maskBit = (mask: number, r: number, c: number): boolean => {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
  };

  const applyFormat = (grid: boolean[][], mask: number) => {
    // EC Level M = 00 -> data = (0 << 3) | mask
    const data = mask;
    let rem = data << 10;
    for (let i = 4; i >= 0; i--) {
      if (rem & (1 << (i + 10))) rem ^= 0x537 << i;
    }
    const fmt = ((data << 10) | rem) ^ 0x5412;
    for (let i = 0; i <= 5; i++) grid[8][i] = Boolean((fmt >> i) & 1);
    grid[8][7] = Boolean((fmt >> 6) & 1);
    grid[8][8] = Boolean((fmt >> 7) & 1);
    grid[7][8] = Boolean((fmt >> 8) & 1);
    for (let i = 9; i < 15; i++) grid[14 - i][8] = Boolean((fmt >> i) & 1);

    for (let i = 0; i < 8; i++) grid[8][N - 1 - i] = Boolean((fmt >> i) & 1);
    for (let i = 8; i < 15; i++) grid[N - 15 + i][8] = Boolean((fmt >> i) & 1);
    grid[4 * spec.version + 9][8] = true;
  };

  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid = mod;

  for (let m = 0; m < 8; m++) {
    const candidate = mod.map((row, r) =>
      row.map((val, c) => (isFunc[r][c] ? val : maskBit(m, r, c) ? !val : val)),
    );
    applyFormat(candidate, m);

    // Simple penalty: runs >= 5 & dark balance
    let score = 0;
    let darkCount = 0;
    for (let r = 0; r < N; r++) {
      let runLen = 1;
      for (let c = 0; c < N; c++) {
        if (candidate[r][c]) darkCount++;
        if (c > 0 && candidate[r][c] === candidate[r][c - 1]) {
          runLen++;
          if (runLen === 5) score += 3;
          else if (runLen > 5) score += 1;
        } else {
          runLen = 1;
        }
      }
    }
    for (let c = 0; c < N; c++) {
      let runLen = 1;
      for (let r = 1; r < N; r++) {
        if (candidate[r][c] === candidate[r - 1][c]) {
          runLen++;
          if (runLen === 5) score += 3;
          else if (runLen > 5) score += 1;
        } else {
          runLen = 1;
        }
      }
    }
    const pct = (darkCount * 100) / (N * N);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;

    if (score < bestScore) {
      bestScore = score;
      bestMask = m;
      bestGrid = candidate;
    }
  }

  void bestMask;
  return bestGrid;
}

export function buildQrSvgString(text: string, fg = '#961F39', bg = '#FFFAF0'): string {
  const grid = encodeQrMatrix(text);
  const quiet = 4;
  const total = grid.length + quiet * 2;
  let path = '';
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid.length; c++) {
      if (grid[r][c]) {
        path += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${bg}"/><path d="${path}" fill="${fg}"/></svg>`;
}
