<script lang="ts">
  import { onMount } from 'svelte';
  import type { CanvasConstraints, StrokePacket } from '@activity/shared';
  import AppIcon from '../ui/AppIcon.svelte';

  interface Props {
    strokes: StrokePacket[];
    constraints: CanvasConstraints;
    disabled?: boolean;
    onStrokeStart: (payload: {
      strokeId: string;
      color: string;
      widthRatio: number;
      point: [number, number];
    }) => void;
    onStrokePoints: (payload: { strokeId: string; points: Array<[number, number]> }) => void;
    onStrokeEnd: (strokeId: string) => void;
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
  let canvasEl: HTMLCanvasElement | undefined = $state();
  let wrapEl: HTMLDivElement | undefined = $state();

  let activeStrokeId: string | null = null;
  let pendingPoints: Array<[number, number]> = [];
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let localSingleStrokeLocked = $state(false);

  // Reset single-stroke lock whenever strokes are externally cleared (new round / undo)
  $effect(() => {
    if (strokes.length === 0) {
      localSingleStrokeLocked = false;
    }
  });

  const isLocked = $derived(
    disabled ||
      (constraints.singleStroke && localSingleStrokeLocked) ||
      (constraints.maxStrokes !== null && strokes.length >= constraints.maxStrokes && !activeStrokeId),
  );

  function clamp01(v: number): number {
    return Math.max(0, Math.min(1, v));
  }

  function getNormalizedPoint(e: PointerEvent): [number, number] {
    if (!canvasEl) return [0.5, 0.5];
    const rect = canvasEl.getBoundingClientRect();
    return [
      clamp01((e.clientX - rect.left) / Math.max(1, rect.width)),
      clamp01((e.clientY - rect.top) / Math.max(1, rect.height)),
    ];
  }

  function flushPendingPoints() {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (activeStrokeId && pendingPoints.length > 0) {
      const batch = pendingPoints;
      pendingPoints = [];
      onStrokePoints({ strokeId: activeStrokeId, points: batch });
    }
  }

  function handlePointerDown(e: PointerEvent) {
    if (isLocked || !canvasEl) return;
    e.preventDefault();
    canvasEl.setPointerCapture(e.pointerId);

    const pt = getNormalizedPoint(e);
    const strokeId = `s-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeStrokeId = strokeId;
    pendingPoints = [];

    onStrokeStart({
      strokeId,
      color: selectedColor,
      widthRatio: selectedSize,
      point: pt,
    });
  }

  function handlePointerMove(e: PointerEvent) {
    if (!activeStrokeId) return;
    e.preventDefault();
    const pt = getNormalizedPoint(e);
    pendingPoints.push(pt);

    if (!flushTimer) {
      flushTimer = setTimeout(() => {
        flushPendingPoints();
      }, 22);
    }
  }

  function finishStroke(e: PointerEvent) {
    if (!activeStrokeId) return;
    e.preventDefault();
    flushPendingPoints();
    const finishedId = activeStrokeId;
    activeStrokeId = null;

    if (constraints.singleStroke) {
      localSingleStrokeLocked = true;
    }
    onStrokeEnd(finishedId);
  }

  function drawAll(now: number) {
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

    ctx.fillStyle = '#fffdf9';
    ctx.fillRect(0, 0, w, h);

    const fadeMs = constraints.fadeAfterMs;

    for (const stroke of strokes) {
      if (stroke.points.length === 0) continue;

      let alpha = 1;
      if (fadeMs && fadeMs > 0) {
        const age = now - stroke.createdAt;
        if (age >= fadeMs) continue;
        alpha = Math.max(0, 1 - age / fadeMs);
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(2, stroke.widthRatio * Math.min(w, h));

      if (stroke.points.length === 1) {
        const [px, py] = stroke.points[0];
        ctx.beginPath();
        ctx.arc(px * w, py * h, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(stroke.points[0][0] * w, stroke.points[0][1] * h);
        for (let i = 1; i < stroke.points.length - 1; i++) {
          const xc = ((stroke.points[i][0] + stroke.points[i + 1][0]) / 2) * w;
          const yc = ((stroke.points[i][1] + stroke.points[i + 1][1]) / 2) * h;
          ctx.quadraticCurveTo(
            stroke.points[i][0] * w,
            stroke.points[i][1] * h,
            xc,
            yc,
          );
        }
        const last = stroke.points[stroke.points.length - 1];
        ctx.lineTo(last[0] * w, last[1] * h);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function resizeCanvas() {
    if (!canvasEl || !wrapEl) return;
    const rect = wrapEl.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.max(240, Math.round(rect.width * dpr));
    const nextH = Math.max(180, Math.round(rect.height * dpr));
    if (canvasEl.width !== nextW || canvasEl.height !== nextH) {
      canvasEl.width = nextW;
      canvasEl.height = nextH;
    }
    drawAll(Date.now());
  }

  onMount(() => {
    resizeCanvas();
    const ro = new ResizeObserver(() => resizeCanvas());
    if (wrapEl) ro.observe(wrapEl);

    let rafId = 0;
    const tick = () => {
      if (constraints.fadeAfterMs) {
        drawAll(Date.now());
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      ro.disconnect();
      cancelAnimationFrame(rafId);
      if (flushTimer) clearTimeout(flushTimer);
    };
  });

  $effect(() => {
    void strokes;
    void constraints;
    drawAll(Date.now());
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
          class:active={selectedColor === color}
          style="background: {color};"
          aria-label="Szín {color}"
          onclick={() => (selectedColor = color)}
        ></button>
      {/each}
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

  <!-- Interactive Touch Canvas -->
  <div class="canvas-wrap" bind:this={wrapEl}>
    <canvas
      bind:this={canvasEl}
      onpointerdown={handlePointerDown}
      onpointermove={handlePointerMove}
      onpointerup={finishStroke}
      onpointercancel={finishStroke}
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

<style>
  .draw-pad-root {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    height: 100%;
    min-height: 260px;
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
  }

  .size-btn.active {
    background: #5fb3d9;
    color: #111827;
    border-color: #5fb3d9;
  }

  .canvas-wrap {
    flex: 1;
    position: relative;
    border-radius: 16px;
    overflow: hidden;
    border: 3px solid #374151;
    background: #fffdf9;
    touch-action: none;
  }

  canvas {
    width: 100%;
    height: 100%;
    display: block;
    touch-action: none;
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
