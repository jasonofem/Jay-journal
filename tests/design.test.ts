import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8');

function tokens(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of css.matchAll(/--jj-([a-z-]+):\s*([^;]+);/g)) {
    out[m[1]] = m[2].trim();
  }
  return out;
}

const T = tokens();

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function luminance([r, g, b]: [number, number, number]): number {
  const ch = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

function contrast(fg: string, bg: string): number {
  const a = luminance(hexToRgb(fg));
  const b = luminance(hexToRgb(bg));
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ['bg', 'surface', 'surface-raised', 'surface-sunken'];
const TEXT_TOKENS = ['text', 'text-secondary', 'text-muted', 'positive', 'negative', 'warning', 'info'];

describe('Design tokens', () => {
  it('uses the emerald accent, not a gold/amber brand colour', () => {
    expect(T.accent?.toLowerCase()).toBe('#34d399');
    // The reference product used a gold accent; make sure it never came back.
    expect(css.toLowerCase()).not.toContain('#c8a55b');
  });

  it('is branded as Jay Journal in the stylesheet vocabulary', () => {
    expect(css).toContain('Jay Journal');
    expect(css).not.toMatch(/\.tcm-/);
  });

  it('meets WCAG AA (4.5:1) for every body-text colour on every surface', () => {
    const failures: string[] = [];
    for (const t of TEXT_TOKENS) {
      for (const s of SURFACES) {
        const ratio = contrast(T[t], T[s]);
        if (ratio < 4.5) failures.push(`${t} on ${s} = ${ratio.toFixed(2)}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('keeps text on the solid accent readable', () => {
    expect(contrast(T['accent-ink'], T.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps semantic colours distinguishable from one another (not colour-only signalling)', () => {
    // Win/loss/BE/warning must not collapse to near-identical hues.
    const pairs: Array<[string, string]> = [
      ['positive', 'negative'],
      ['positive', 'warning'],
      ['negative', 'info'],
    ];
    for (const [a, b] of pairs) {
      const ra = hexToRgb(T[a]);
      const rb = hexToRgb(T[b]);
      const distance = Math.sqrt(
        (ra[0] - rb[0]) ** 2 + (ra[1] - rb[1]) ** 2 + (ra[2] - rb[2]) ** 2
      );
      expect(distance).toBeGreaterThan(60);
    }
  });
});

describe('Copy safety', () => {
  it('contains no reference-product branding anywhere in the shipped source', () => {
    const roots = ['src', 'public', 'README.md', 'docs'];
    const offenders: string[] = [];
    const walk = (p: string) => {
      const full = path.join(process.cwd(), p);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        for (const entry of fs.readdirSync(full)) walk(path.join(p, entry));
        return;
      }
      if (!/\.(tsx?|css|md|svg|json)$/.test(p)) return;
      const body = fs.readFileSync(full, 'utf8');
      // These roots ship to users, so any reference-product branding is a leak.
      if (/\bTitan\b|\bTCM\b|prop firm/i.test(body)) offenders.push(p);
    };
    roots.forEach(walk);
    expect(offenders).toEqual([]);
  });
});
