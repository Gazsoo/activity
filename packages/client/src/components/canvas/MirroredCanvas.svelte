<script lang="ts">
  import { onMount } from 'svelte';
  import type { CanvasConstraints, StrokePacket } from '@activity/shared';

  interface Props {
    strokes: StrokePacket[];
    constraints: CanvasConstraints;
  }

  let { strokes, constraints }: Props = $props();

  let canvasEl: HTMLCanvasElement | undefined = $state();
  let containerEl: HTMLDivElement | undefined = $state();

  function drawAll(now: number) {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;

    const w = canvasEl.width;
    const h = canvasEl.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle paper background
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
    if (!canvasEl || !containerEl) return;
    const rect = containerEl.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const nextW = Math.max(300, Math.round(rect.width * dpr));
    const nextH = Math.max(200, Math.round(rect.height * dpr));
    if (canvasEl.width !== nextW || canvasEl.height !== nextH) {
      canvasEl.width = nextW;
      canvasEl.height = nextH;
    }
    drawAll(Date.now());
  }

  onMount(() => {
    resizeCanvas();
    const ro = new ResizeObserver(() => resizeCanvas());
    if (containerEl) ro.observe(containerEl);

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
    };
  });

  $effect(() => {
    // Re-render whenever strokes array or constraints update
    void strokes;
    void constraints;
    drawAll(Date.now());
  });
</script>

<div class="mirrored-canvas-wrap" bind:this={containerEl}>
  <canvas bind:this={canvasEl}></canvas>
</div>

<style>
  .mirrored-canvas-wrap {
    width: 100%;
    height: 100%;
    position: relative;
    border-radius: 16px;
    overflow: hidden;
    border: 4px solid #18181b;
    background: #fffdf9;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
  }

  canvas {
    width: 100%;
    height: 100%;
    display: block;
  }
</style>
