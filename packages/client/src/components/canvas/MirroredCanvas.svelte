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

  let canvasEl: HTMLCanvasElement | undefined = $state();
  let outerEl: HTMLDivElement | undefined = $state();
  let stageStyle = $state('width: 100%; height: 100%;');
  let dirty = true;

  function drawAll(now: number) {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;

    const w = canvasEl.width;
    const h = canvasEl.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = PAPER_BG;
    ctx.fillRect(0, 0, w, h);

    renderStrokes(ctx, w, h, strokes, constraints.fadeAfterMs, now);

    if (cursor) {
      renderBrushCursor(ctx, w, h, cursor);
    }
  }

  function resizeCanvas() {
    if (!canvasEl || !outerEl) return;
    const rect = outerEl.getBoundingClientRect();
    const availW = Math.max(200, rect.width);
    const availH = Math.max(150, rect.height);
    const fitW = Math.floor(Math.min(availW, (availH * 4) / 3));
    const fitH = Math.floor((fitW * 3) / 4);
    stageStyle = `width: ${fitW}px; height: ${fitH}px;`;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.max(400, Math.round(fitW * dpr));
    const nextH = Math.max(300, Math.round(fitH * dpr));
    if (canvasEl.width !== nextW || canvasEl.height !== nextH) {
      canvasEl.width = nextW;
      canvasEl.height = nextH;
      dirty = true;
    }
  }

  onMount(() => {
    resizeCanvas();
    const ro = new ResizeObserver(() => resizeCanvas());
    if (outerEl) ro.observe(outerEl);

    let rafId = 0;
    const tick = () => {
      if (dirty || constraints.fadeAfterMs) {
        dirty = false;
        drawAll(Date.now());
      }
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
    void cursor;
    dirty = true;
  });
</script>

<div class="mirrored-outer" bind:this={outerEl}>
  <div class="mirrored-canvas-stage" style={stageStyle}>
    <canvas bind:this={canvasEl}></canvas>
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
    width: 100%;
    height: 100%;
    display: block;
  }
</style>
