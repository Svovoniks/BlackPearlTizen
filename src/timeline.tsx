import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { keyNames } from './navigation';
import { time, type Player } from './player';
import { Icon } from './icons';

type Drag = { source: string | number; target: number; timer?: number };

// Keep tentative positions local. Repeated seeks would make the PC convert
// segments the viewer only passes over. Release commits one seek.
export function Timeline({ p, reveal }: { p: Player; reveal: () => void }) {
  const duration = p.stream!.durationMs;
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const position = Math.min(duration, preview ?? p.position);
  const percent = duration ? (100 * position) / duration : 0;

  function update(d: Drag, target: number) {
    d.target = Math.max(0, Math.min(duration, target));
    setPreview(d.target);
  }
  function finish(commit = false) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    clearInterval(d.timer);
    setPreview(null);
    if (commit) {
      p.seek(d.target);
      reveal();
    }
  }
  function cancel() {
    if (!drag.current) return;
    finish();
    reveal();
  }
  function cancelPointer(e: PointerEvent) {
    if (drag.current?.source === e.pointerId) cancel();
  }
  useLayoutEffect(() => {
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('blur', cancel);
      clearInterval(drag.current?.timer);
    };
  }, []);

  function press(key: string) {
    if (drag.current?.source === key) return;
    finish();
    const start = performance.now();
    const direction = key === 'Left' ? -1 : 1;
    const d: Drag = { source: key, target: p.position };
    drag.current = d;
    update(d, p.position + direction * 10000);
    reveal();
    // Time-based so acceleration is independent of TV key repeat and frame rate.
    const scanStart = start + 350;
    let last = scanStart;
    d.timer = window.setInterval(() => {
      const now = performance.now();
      if (now <= last) return;
      const ramp = Math.min(1, (now - scanStart) / 3000);
      // Start gently, then cover even a long film in about nine seconds.
      const rate = Math.min(30, duration / 5000) + (duration / 9000) * ramp * ramp;
      update(d, d.target + direction * rate * (now - last));
      last = now;
    }, 40);
  }
  function point(el: HTMLElement, clientX: number) {
    const rect = el.getBoundingClientRect();
    update(drag.current!, (duration * (clientX - rect.left)) / rect.width);
  }

  return (
    <div class="playhead">
      <div class="now">
        <h2>{p.stream!.title}</h2>
        <span>
          {time(p.position)} <b>/</b> {time(duration)}
        </span>
      </div>
      <div
        class={'timeline' + (preview !== null ? ' dragging' : '')}
        tabIndex={0}
        role="slider"
        data-focus="timeline"
        aria-label="Playback position"
        aria-valuemin={0}
        aria-valuemax={Math.floor(duration / 1000)}
        aria-valuenow={Math.floor(position / 1000)}
        aria-valuetext={time(position) + ' of ' + time(duration)}
        onKeyDown={(e) => {
          const key = keyNames[e.keyCode];
          if (key !== 'Left' && key !== 'Right') return;
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) press(key);
        }}
        onKeyUp={(e) => {
          if (drag.current?.source === keyNames[e.keyCode]) finish(true);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return;
          e.preventDefault();
          finish();
          const el = e.currentTarget;
          el.focus({ preventScroll: true });
          el.setPointerCapture(e.pointerId);
          drag.current = { source: e.pointerId, target: p.position };
          point(el, e.clientX);
        }}
        onPointerMove={(e) => {
          if (drag.current?.source === e.pointerId) point(e.currentTarget, e.clientX);
        }}
        onPointerUp={(e) => {
          if (drag.current?.source !== e.pointerId) return;
          point(e.currentTarget, e.clientX);
          finish(true);
        }}
        onPointerCancel={cancelPointer}
        onLostPointerCapture={cancelPointer}
        onBlur={() => finish()}
      >
        <div class="track">
          <i style={{ width: percent + '%' }} />
        </div>
        <div class="readout" aria-hidden="true" style={{ left: Math.min(94, Math.max(6, percent)) + '%' }}>
          {time(position)}
          <b>/</b>
          {time(duration)}
        </div>
        <div class={'scan-help' + (percent < 50 ? ' end' : '')} aria-hidden="true">
          Hold <Icon name="back" />
          <Icon name="back" /> to scan
          <Icon name="down" /> Controls
        </div>
      </div>
    </div>
  );
}
