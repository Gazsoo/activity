<script lang="ts">
  import { onMount } from 'svelte';
  import type { CanvasConstraints, CursorPacket, StrokePacket } from '@activity/shared';
  import { PAPER_BG, renderBrushCursor, renderStrokes } from '../../lib/canvasRenderer.js';

  interface Props {
    strokes: StrokePacket[];
    constraints: CanvasConstraints;
    cursor?: CursorPacket | null;
  }

  let { strokes, constraints, cursor = null }: Props = $props();

  let strokeCanvasEl: HTMLCanvasElement | undefined = $state();
  let cursorCanvasEl: HTMLCanvasElement | undefined = $state();
  let outerEl: HTMLDivElement | undefined = $state();
  let stageStyle = $state('width: 100%; height: 100%;');

  let strokesDirty = true;

  // Smoothly interpolated TV cursor state (decoupled from network sampling rate!)
  let targetCursor: CursorPacket | null = null;
  let displayCursor: CursorPacket | null = null;
  let cursorAlpha = 0;

  function drawStrokesLayer(now: number) {
    if (!strokeCanvasEl) return;
    const ctx = strokeCanvasEl.getContext('2d');
    if (!ctx) return;

    const w = strokeCanvasEl.width;
    const h = strokeCanvasEl.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = PAPER_BG;
    ctx.fillRect(0, 0, w, h);

    renderStrokes(ctx, w, h, strokes, constraints.fadeAfterMs, now);
  }

  function stepCursorLayer(dtSec: number) {
    if (!cursorCanvasEl) return;
    const ctx = cursorCanvasEl.getContext('2d');
    if (!ctx) return;

    const w = cursorCanvasEl.width;
    const h = cursorCanvasEl.height;

    if (targetCursor) {
      if (!displayCursor) {
        // Snap on initial appearance so cursor doesn't fly in from (0, 0)
        displayCursor = { ...targetCursor };
      } else {
        // Frame-rate-independent exponential smoothing (~32ms time constant: silky yet snappy!)
        const t = 1 - Math.exp(-dtSec * 30);
        displayCursor.x += (targetCursor.x - displayCursor.x) * t;
        displayCursor.y += (targetCursor.y - displayCursor.y) * t;
        displayCursor.widthRatio += (targetCursor.widthRatio - displayCursor.widthRatio) * t;
        displayCursor.color = targetCursor.color;
        displayCursor.drawing = targetCursor.drawing;
      }
      cursorAlpha = Math.min(1, cursorAlpha + dtSec * 12);
    } else if (cursorAlpha > 0) {
      cursorAlpha = Math.max(0, cursorAlpha - dtSec * 8);
      if (cursorAlpha === 0) {
        displayCursor = null;
      }
    } else {
      return;
    }

    ctx.clearRect(0, 0, w, h);
    if (displayCursor && cursorAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = cursorAlpha;
      renderBrushCursor(ctx, w, h, displayCursor);
      ctx.restore();
    }
  }

  function resizeCanvas() {
    if (!strokeCanvasEl || !cursorCanvasEl || !outerEl) return;
    const rect = outerEl.getBoundingClientRect();
    const availW = Math.max(240, rect.width);
    const availH = Math.max(150, rect.height);
    // 16:10 matches DrawingCanvas 1:1 so circles stay perfectly round on both tablet and TV
    const fitW = Math.floor(Math.min(availW, (availH * 16) / 10));
    const fitH = Math.floor((fitW * 10) / 16);
    stageStyle = `width: ${fitW}px; height: ${fitH}px;`;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.max(480, Math.round(fitW * dpr));
    const nextH = Math.max(300, Math.round(fitH * dpr));
    if (strokeCanvasEl.width !== nextW || strokeCanvasEl.height !== nextH) {
      strokeCanvasEl.width = nextW;
      strokeCanvasEl.height = nextH;
      cursorCanvasEl.width = nextW;
      cursorCanvasEl.height = nextH;
      strokesDirty = true;
    }
  }

  onMount(() => {
    resizeCanvas();
    const ro = new ResizeObserver(() => resizeCanvas());
    if (outerEl) ro.observe(outerEl);

    let rafId = 0;
    let lastFrameMs = performance.now();

    const tick = (frameMs: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (frameMs - lastFrameMs) / 1000));
      lastFrameMs = frameMs;

      if (strokesDirty || constraints.fadeAfterMs) {
        strokesDirty = false;
        drawStrokesLayer(Date.now());
      }
      stepCursorLayer(dtSec);

      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      ro.disconnect();
      cancelAnimationFrame(rafId);
    };
  });

  $effect(() => {
    void strokes;
    void constraints;
    strokesDirty = true;
  });

  $effect(() => {
    targetCursor = cursor;
  });
</script>

<div class="mirrored-outer" bind:this={outerEl}>
  <div class="mirrored-canvas-stage" style={stageStyle}>
    <canvas class="stroke-layer" bind:this={strokeCanvasEl}></canvas>
    <canvas class="cursor-layer" bind:this={cursorCanvasEl}></canvas>
  </div>
</div>

<style>
  .mirrored-outer {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .mirrored-canvas-stage {
    position: relative;
    border-radius: 16px;
    overflow: hidden;
    border: 4px solid #18181b;
    background: #fffdf9;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
    flex-shrink: 0;
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }

  .cursor-layer {
    pointer-events: none;
  }
</style>
