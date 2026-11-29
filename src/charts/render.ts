import * as vega from 'vega';
import * as vl from 'vega-lite';
import { Resvg } from '@resvg/resvg-js';
import { SIZE, vlConfig } from './theme.js';

export type VlSpec = vl.TopLevelSpec;

/** Inner plot size for single-view specs so the final PNG is ~SIZE×SIZE. */
export const PLOT_W = 900;
export const PLOT_H = 760;

export async function renderPng(spec: VlSpec): Promise<Buffer> {
  const s = spec as unknown as Record<string, unknown>;
  const isComposite = 'vconcat' in s || 'hconcat' in s || 'concat' in s;
  const full = {
    $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
    ...(isComposite ? {} : { width: PLOT_W, height: PLOT_H }),
    ...s,
    config: { ...vlConfig, ...((s.config as object) ?? {}) },
  } as VlSpec;
  const compiled = vl.compile(full).spec;
  const view = new vega.View(vega.parse(compiled), { renderer: 'none' });
  const svg = await view.toSVG();
  view.finalize();
  return new Resvg(svg, {
    fitTo: { mode: 'width', value: SIZE },
    font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' },
    background: vlConfig.background,
  })
    .render()
    .asPng();
}
