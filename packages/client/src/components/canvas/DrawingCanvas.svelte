<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    CanvasConstraints,
    CanvasPoint,
    CursorPacket,
    StrokePacket,
  } from '@activity/shared';
  import { PAPER_BG, renderBrushCursor, renderStrokes } from '../../lib/canvasRenderer.js';
  import AppIcon from '../ui/AppIcon.svelte';

  interface Props {
    strokes: StrokePacket[];
    constraints: CanvasConstraints;
    disabled?: boolean;
    onStrokeStart: (payload: {
      strokeId: string;
      color: string;
      widthRatio: number;
      point: CanvasPoint;
    }) => void;
    onStrokePoints: (payload: { strokeId: string; points: CanvasPoint[] }) => void;
    onStrokeEnd: (strokeId: string) => void;
    onCursorMove?: (cursor: CursorPacket | null) => void;
    onClear: () => void;
    onUndo: () => void;
  }

  let {
    strokes,
    constraints,
    disabled = false,
    onStrokeStart,
    onStrokePoints,
    onStrokeEnd,
    onCursorMove,
    onClear,
    onUndo,
  }: Props = $props();

  const PALETTE = ['#111827', '#dc2626', '#2563eb', '#16a34a', '#ea580c', '#9333ea'];
  const SIZES = [
    { label: 'S', ratio: 0.008 },
    { label: 'M', ratio: 0.016 },
    { label: 'L', ratio: 0.03 },
  ];

  let selectedColor = $state('#111827');
  let selectedSize = $state(0.016);
  let eraserTool = $state(false);
  let canvasEl: HTMLCanvasElement | undefined = $state();
  let outerEl: HTMLDivElement | undefined = $state();
  let stageStyle = $state('width: 100%; height: 100%;');

  // Zero-latency local drawing state (renders directly on rAF without waiting for parent batch)
  let activePointerId: number | null = null;
  let activeStroke: StrokePacket | null = null;
  let pendingNetPoints: CanvasPoint[] = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let lastFilteredX = 0;
  let lastFilteredY = 0;
  let lastEmittedX = 0;
  let lastEmittedY = 0;
  let lastPenActivityMs = 0;
  let localCursor: CursorPacket | null = null;
  let lastCursorEmitMs = 0;
  let dirty = true;

  let localSingleStrokeLocked = $state(false);

  $effect(() => {
    if (strokes.length === 0) {
      localSingleStrokeLocked = false;
      activeStroke = null;
    }
    if (constraints.disableEraser && eraserTool) {
      eraserTool = false;
    }
    dirty = true;
  });

  const isLocked = $derived(
    disabled ||
      (constraints.singleStroke && localSingleStrokeLocked) ||
      (constraints.maxStrokes !== null && strokes.length >= constraints.maxStrokes && !activeStroke),
  );

  function clamp01(v: number): number {
    return Math.max(0, Math.min(1, v));
  }

  function isHardwarePenEraser(e: PointerEvent): boolean {
    if (constraints.disableEraser) return false;
    return e.pointerType === 'pen' && (e.buttons === 32 || e.button === 5);
  }

  function effectiveColor(e?: PointerEvent): string {
    if (e && isHardwarePenEraser(e)) return PAPER_BG;
    if (eraserTool && !constraints.disableEraser) return PAPER_BG;
    return selectedColor;
  }

  function effectiveWidth(e?: PointerEvent): number {
    const isErasing = (e && isHardwarePenEraser(e)) || (eraserTool && !constraints.disableEraser);
    return isErasing ? Math.min(0.07, selectedSize * 1.9) : selectedSize;
  }

  function shouldRejectPalm(e: PointerEvent): boolean {
    if (e.pointerType === 'pen') {
      lastPenActivityMs = performance.now();
      return false;
    }
    if (e.pointerType === 'touch') {
      // Ignore resting palm touches while a stylus is active or hovered recently (600ms window)
      if (activePointerId !== null && e.pointerId !== activePointerId) return true;
      if (performance.now() - lastPenActivityMs < 600) return true;
    }
    return false;
  }

  function readPoint(e: PointerEvent): CanvasPoint {
    if (!canvasEl) return [0.5, 0.5];
    const rect = canvasEl.getBoundingClientRect();
    const x = clamp01((e.clientX - rect.left) / Math.max(1, rect.width));
    const y = clamp01((e.clientY - rect.top) / Math.max(1, rect.height));
    // Include real stylus pressure when pointerType is 'pen' and pressure is meaningful
    if (e.pointerType === 'pen' && e.pressure > 0 && e.pressure < 1) {
      return [x, y, clamp01(e.pressure)];
    }
    return [x, y];
  }

  function emitCursorThrottled(cursor: CursorPacket | null, force = false) {
    localCursor = cursor;
    dirty = true;
    if (!onCursorMove) return;

    const now = performance.now();
    if (force || cursor === null || now - lastCursorEmitMs >= 16) {
      lastCursorEmitMs = now;
      onCursorMove(cursor);
    }
  }

  function flushPendingPoints() {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (activeStroke && pendingNetPoints.length > 0) {
      const batch = pendingNetPoints;
      pendingNetPoints = [];
      onStrokePoints({ strokeId: activeStroke.strokeId, points: batch });
    }
  }

  function handlePointerDown(e: PointerEvent) {
    if (isLocked || !canvasEl) return;
    if (shouldRejectPalm(e)) return;
    // Ignore secondary mouse buttons (right-click) except pen eraser button (5)
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    e.preventDefault();
    try {
      canvasEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }

    const pt = readPoint(e);
    const color = effectiveColor(e);
    const widthRatio = effectiveWidth(e);
    const strokeId = `s-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    activePointerId = e.pointerId;
    lastFilteredX = pt[0];
    lastFilteredY = pt[1];
    lastEmittedX = pt[0];
    lastEmittedY = pt[1];
    pendingNetPoints = [];

    activeStroke = {
      strokeId,
      color,
      widthRatio,
      points: [pt],
      createdAt: Date.now(),
    };
    dirty = true;

    emitCursorThrottled(
      {
        x: pt[0],
        y: pt[1],
        color,
        widthRatio,
        drawing: true,
      },
      true,
    );

    onStrokeStart({
      strokeId,
      color,
      widthRatio,
      point: pt,
    });
  }

  function handlePointerMove(e: PointerEvent) {
    if (!canvasEl) return;
    if (shouldRejectPalm(e)) return;

    // Hover cursor preview (crucial for Wacom / Huion drawing tablets & mouse!)
    if (activePointerId === null || e.pointerId !== activePointerId) {
      if (e.pointerType === 'pen' || e.pointerType === 'mouse') {
        const pt = readPoint(e);
        emitCursorThrottled({
          x: pt[0],
          y: pt[1],
          color: effectiveColor(e),
          widthRatio: effectiveWidth(e),
          drawing: false,
        });
      }
      return;
    }

    if (!activeStroke) return;
    e.preventDefault();

    // Sample all high-frequency coalesced stylus/tablet events (120-240Hz!)
    const coalesced =
      typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    const eventsToProcess = coalesced.length > 0 ? coalesced : [e];

    // Smooth micro-jitter lightly while keeping stylus super crisp
    const alpha = e.pointerType === 'pen' ? 0.74 : 0.58;
    const minDistSq = 0.0018 * 0.0018;

    for (const ev of eventsToProcess) {
      const raw = readPoint(ev);
      lastFilteredX = lastFilteredX + alpha * (raw[0] - lastFilteredX);
      lastFilteredY = lastFilteredY + alpha * (raw[1] - lastFilteredY);

      const dx = lastFilteredX - lastEmittedX;
      const dy = lastFilteredY - lastEmittedY;
      if (dx * dx + dy * dy < minDistSq) continue;

      lastEmittedX = lastFilteredX;
      lastEmittedY = lastFilteredY;

      const smoothed: CanvasPoint =
        raw.length === 3 ? [lastFilteredX, lastFilteredY, raw[2]] : [lastFilteredX, lastFilteredY];

      activeStroke.points.push(smoothed);
      pendingNetPoints.push(smoothed);
    }

    dirty = true;

    emitCursorThrottled({
      x: lastFilteredX,
      y: lastFilteredY,
      color: activeStroke.color,
      widthRatio: activeStroke.widthRatio,
      drawing: true,
    });

    if (pendingNetPoints.length > 0 && !flushTimer) {
      flushTimer = setTimeout(() => {
        flushPendingPoints();
      }, 16);
    }
  }

  function finishStroke(e: PointerEvent) {
    if (activePointerId === null || e.pointerId !== activePointerId || !activeStroke) return;
    e.preventDefault();
    flushPendingPoints();
    const finishedId = activeStroke.strokeId;
    const endColor = effectiveColor(e);
    const endWidth = effectiveWidth(e);

    activePointerId = null;
    activeStroke = null;
    dirty = true;

    if (constraints.singleStroke) {
      localSingleStrokeLocked = true;
    }
    onStrokeEnd(finishedId);

    // Keep hover cursor visible for pen/mouse; clear for touch finger lift
    if (e.pointerType === 'pen' || e.pointerType === 'mouse') {
      const pt = readPoint(e);
      emitCursorThrottled(
        { x: pt[0], y: pt[1], color: endColor, widthRatio: endWidth, drawing: false },
        true,
      );
    } else {
      emitCursorThrottled(null, true);
    }
  }

  function handlePointerLeave(e: PointerEvent) {
    if (activePointerId !== null && e.pointerId === activePointerId) {
      return;
    }
    emitCursorThrottled(null, true);
  }

  function drawFrame(now: number) {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;

    const w = canvasEl.width;
    const h = canvasEl.height;
    ctx.clearRect(0, 0, w, h);

    if (constraints.blindOnPhone) {
      ctx.fillStyle = '#18181b';
      ctx.fillRect(0, 0, w, h);
      return;
    }

    ctx.fillStyle = PAPER_BG;
    ctx.fillRect(0, 0, w, h);

    // Combine committed strokes with zero-latency local active stroke (deduplicated by strokeId)
    const strokesToRender = activeStroke
      ? [...strokes.filter((s) => s.strokeId !== activeStroke!.strokeId), activeStroke]
      : strokes;

    renderStrokes(ctx, w, h, strokesToRender, constraints.fadeAfterMs, now);

    if (localCursor && !disabled) {
      renderBrushCursor(ctx, w, h, localCursor);
    }
  }

  function resizeCanvas() {
    if (!canvasEl || !outerEl) return;
    const rect = outerEl.getBoundingClientRect();
    const availW = Math.max(160, rect.width - 4);
    const availH = Math.max(100, rect.height - 4);
    // 16:10 matches Wacom/Huion drawing tablets, modern tablets/laptops, and fills 16:9 TVs cleanly
    const fitW = Math.floor(Math.min(availW, (availH * 16) / 10));
    const fitH = Math.floor((fitW * 10) / 16);
    stageStyle = `width: ${fitW}px; height: ${fitH}px;`;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.max(400, Math.round(fitW * dpr));
    const nextH = Math.max(250, Math.round(fitH * dpr));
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
        drawFrame(Date.now());
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      ro.disconnect();
      cancelAnimationFrame(rafId);
      if (flushTimer) clearTimeout(flushTimer);
      onCursorMove?.(null);
    };
  });
</script>

<div class="draw-pad-root">
  <!-- Compact Toolbar -->
  <div class="toolbar">
    <div class="swatches">
      {#each PALETTE as color (color)}
        <button
          type="button"
          class="swatch"
          class:active={!eraserTool && selectedColor === color}
          style="background: {color};"
          aria-label="Szín {color}"
          onclick={() => {
            selectedColor = color;
            eraserTool = false;
          }}
        ></button>
      {/each}
      <button
        type="button"
        class="tool-btn"
        class:active-tool={eraserTool}
        aria-label="Radír"
        title="Radír"
        disabled={disabled || constraints.disableEraser}
        onclick={() => (eraserTool = !eraserTool)}
      >
        <AppIcon name="eraser" size={18} weight="bold" />
      </button>
    </div>

    <div class="sizes">
      {#each SIZES as size (size.label)}
        <button
          type="button"
          class="size-btn"
          class:active={selectedSize === size.ratio}
          onclick={() => (selectedSize = size.ratio)}
        >
          {size.label}
        </button>
      {/each}
    </div>

    <div class="tools">
      <button
        type="button"
        class="tool-btn"
        aria-label="Utolsó vonal visszavonása"
        disabled={disabled || constraints.disableUndo || strokes.length === 0}
        onclick={onUndo}
      >
        <AppIcon name="undo" size={18} weight="bold" />
      </button>
      <button
        type="button"
        class="tool-btn"
        aria-label="Rajztábla törlése"
        disabled={disabled || constraints.disableEraser || strokes.length === 0}
        onclick={onClear}
      >
        <AppIcon name="trash" size={18} weight="bold" />
      </button>
    </div>
  </div>

  <!-- Locked 4:3 Canvas Stage (matches TV 1:1 with zero stretching!) -->
  <div class="canvas-outer" bind:this={outerEl}>
    <div class="canvas-stage" style={stageStyle}>
      <canvas
        bind:this={canvasEl}
        onpointerdown={handlePointerDown}
        onpointermove={handlePointerMove}
        onpointerup={finishStroke}
        onpointercancel={finishStroke}
        onpointerleave={handlePointerLeave}
        oncontextmenu={(e) => e.preventDefault()}
        ondragstart={(e) => e.preventDefault()}
      ></canvas>

      {#if constraints.blindOnPhone}
        <div class="canvas-veil">
          <div class="veil-icon"><AppIcon name="eye-slash" size={44} /></div>
          <strong>VAKRAJZ AKTÍV!</strong>
          <span>Rajzolj ide — csak a TV-n látszik!</span>
        </div>
      {/if}

      {#if constraints.singleStroke && localSingleStrokeLocked}
        <div class="canvas-lock-pill">
          <AppIcon name="scribble-loop" size={16} />
          <span>Egy vonal elhasználva — rajztábla lezárva</span>
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .draw-pad-root {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    height: 100%;
    min-height: 260px;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }

  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    background: #1f2937;
    padding: 8px 10px;
    border-radius: 14px;
  }

  .swatches,
  .sizes,
  .tools {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .swatch {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.3);
    padding: 0;
  }

  .swatch.active {
    border-color: #f7d117;
    transform: scale(1.16);
    box-shadow: 0 0 0 2px #111827;
  }

  .size-btn,
  .tool-btn {
    border: 1px solid rgba(255, 255, 255, 0.2);
    background: rgba(255, 255, 255, 0.08);
    color: #fff;
    border-radius: 8px;
    padding: 5px 10px;
    font-weight: 800;
    font-size: 0.85rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .size-btn.active,
  .tool-btn.active-tool {
    background: #5fb3d9;
    color: #111827;
    border-color: #5fb3d9;
  }

  .canvas-outer {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #0b1220;
    border-radius: 14px;
    padding: 2px;
  }

  .canvas-stage {
    position: relative;
    border-radius: 13px;
    overflow: hidden;
    border: 3px solid #374151;
    background: #fffdf9;
    touch-action: none;
    cursor: none;
    flex-shrink: 0;
  }

  canvas {
    width: 100%;
    height: 100%;
    display: block;
    touch-action: none;
    cursor: none;
  }

  .canvas-veil {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    pointer-events: none;
    color: #fde68a;
    text-align: center;
    padding: 16px;
  }

  .veil-icon {
    font-size: 2.5rem;
  }

  .canvas-lock-pill {
    position: absolute;
    bottom: 10px;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(17, 24, 39, 0.92);
    color: #fde68a;
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 0.85rem;
    font-weight: 700;
    pointer-events: none;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
</style>
