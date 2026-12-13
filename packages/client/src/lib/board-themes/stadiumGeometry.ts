export interface StadiumPoint {
  x: number;
  y: number;
  /** Outward unit normal vector */
  nx: number;
  ny: number;
  /** Angle in degrees pointing outward from the center island */
  outwardDeg: number;
}

export interface BarrierArrowGeometry {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  badgeX: number;
  badgeY: number;
  angleDeg: number;
}

export interface TileGeometry {
  index: number;
  cellPath: string;
  wedgePath: string;
  center: StadiumPoint;
  iconAnchor: StadiumPoint;
  pawnAnchor: StadiumPoint;
  barrierArrow: BarrierArrowGeometry;
}

export const BOARD_VIEWBOX = {
  width: 1200,
  height: 760,
  cx: 600,
  cy: 380,
  halfStraight: 245,
  rOuter: 342,
  rInner: 222,
} as const;

const R_MID = (BOARD_VIEWBOX.rOuter + BOARD_VIEWBOX.rInner) / 2;

/**
 * Samples a point along the stadium (capsule) track perimeter clockwise,
 * starting at the top-center seam (START) and wrapping back to top-center (CÉL).
 */
export function sampleStadium(t: number, radius: number): StadiumPoint {
  const { cx, cy, halfStraight: S } = BOARD_VIEWBOX;
  const arcLen = Math.PI * R_MID;
  const totalLen = 4 * S + 2 * arcLen;
  const d = (((t % 1) + 1) % 1) * totalLen;

  // 1. Top-right straight: x goes cx -> cx + S, y = cy - radius
  if (d <= S) {
    return {
      x: cx + d,
      y: cy - radius,
      nx: 0,
      ny: -1,
      outwardDeg: -90,
    };
  }

  // 2. Right semicircle: angle -pi/2 -> +pi/2 around (cx + S, cy)
  if (d <= S + arcLen) {
    const frac = (d - S) / arcLen;
    const angle = -Math.PI / 2 + frac * Math.PI;
    const nx = Math.cos(angle);
    const ny = Math.sin(angle);
    return {
      x: cx + S + radius * nx,
      y: cy + radius * ny,
      nx,
      ny,
      outwardDeg: (angle * 180) / Math.PI,
    };
  }

  // 3. Bottom straight: x goes cx + S -> cx - S, y = cy + radius
  if (d <= 3 * S + arcLen) {
    const dist = d - (S + arcLen);
    return {
      x: cx + S - dist,
      y: cy + radius,
      nx: 0,
      ny: 1,
      outwardDeg: 90,
    };
  }

  // 4. Left semicircle: angle +pi/2 -> +3pi/2 around (cx - S, cy)
  if (d <= 3 * S + 2 * arcLen) {
    const frac = (d - (3 * S + arcLen)) / arcLen;
    const angle = Math.PI / 2 + frac * Math.PI;
    const nx = Math.cos(angle);
    const ny = Math.sin(angle);
    return {
      x: cx - S + radius * nx,
      y: cy + radius * ny,
      nx,
      ny,
      outwardDeg: (angle * 180) / Math.PI,
    };
  }

  // 5. Top-left straight: x goes cx - S -> cx, y = cy - radius
  const dist = d - (3 * S + 2 * arcLen);
  return {
    x: cx - S + dist,
    y: cy - radius,
    nx: 0,
    ny: -1,
    outwardDeg: -90,
  };
}

function fmt(n: number): string {
  return n.toFixed(1);
}

/**
 * Generates curved tile cells, iconic inner-to-outer triangular Activity wedges,
 * and icon/pawn anchors for any tile count N (e.g., 24, 42, 56).
 */
export function buildStadiumTileGeometries(tileCount: number): TileGeometry[] {
  const { rOuter, rInner } = BOARD_VIEWBOX;
  const rWedgeTip = rInner + (rOuter - rInner) * 0.56;
  const rIcon = rInner + (rOuter - rInner) * 0.74;
  const rPawn = rInner + (rOuter - rInner) * 0.44;
  const samples = 4;

  const list: TileGeometry[] = [];
  for (let i = 0; i < tileCount; i++) {
    const t0 = i / tileCount;
    const t1 = (i + 1) / tileCount;
    const tMid = (t0 + t1) / 2;

    const outerPts: StadiumPoint[] = [];
    const innerPts: StadiumPoint[] = [];
    for (let s = 0; s <= samples; s++) {
      const t = t0 + ((t1 - t0) * s) / samples;
      outerPts.push(sampleStadium(t, rOuter));
      innerPts.push(sampleStadium(t, rInner));
    }

    const cellCommands: string[] = [`M ${fmt(outerPts[0].x)} ${fmt(outerPts[0].y)}`];
    for (let s = 1; s < outerPts.length; s++) {
      cellCommands.push(`L ${fmt(outerPts[s].x)} ${fmt(outerPts[s].y)}`);
    }
    for (let s = innerPts.length - 1; s >= 0; s--) {
      cellCommands.push(`L ${fmt(innerPts[s].x)} ${fmt(innerPts[s].y)}`);
    }
    cellCommands.push('Z');

    // Iconic Activity wedge triangle pointing outward from inner rim toward icon
    const pad = (t1 - t0) * 0.14;
    const wLeft = sampleStadium(t0 + pad, rInner + 2);
    const wRight = sampleStadium(t1 - pad, rInner + 2);
    const wTip = sampleStadium(tMid, rWedgeTip);
    const wedgePath = `M ${fmt(wLeft.x)} ${fmt(wLeft.y)} L ${fmt(wTip.x)} ${fmt(wTip.y)} L ${fmt(wRight.x)} ${fmt(wRight.y)} Z`;

    // Iconic Activity Professional purple S barrier arrow cutting across the exit edge
    const bOuter = sampleStadium(t1, rOuter + 24);
    const bInner = sampleStadium(t1, rInner - 52);
    const bBadge = sampleStadium(t1, rInner - 82);
    const angleDeg = (Math.atan2(bInner.y - bOuter.y, bInner.x - bOuter.x) * 180) / Math.PI;

    list.push({
      index: i,
      cellPath: cellCommands.join(' '),
      wedgePath,
      center: sampleStadium(tMid, R_MID),
      iconAnchor: sampleStadium(tMid, rIcon),
      pawnAnchor: sampleStadium(tMid, rPawn),
      barrierArrow: {
        x1: bOuter.x,
        y1: bOuter.y,
        x2: bInner.x,
        y2: bInner.y,
        badgeX: bBadge.x,
        badgeY: bBadge.y,
        angleDeg,
      },
    });
  }

  return list;
}

export function getPawnOffset(slotIndex: number, totalOnTile: number): { dx: number; dy: number } {
  if (totalOnTile <= 1) return { dx: 0, dy: 0 };
  const radius = totalOnTile === 2 ? 12 : 15;
  const angle = (slotIndex / totalOnTile) * Math.PI * 2 - Math.PI / 4;
  return {
    dx: Math.cos(angle) * radius,
    dy: Math.sin(angle) * radius,
  };
}
