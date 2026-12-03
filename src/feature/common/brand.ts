/**
 * CollectorFleetManager's visual identity: a teal-to-blue palette and a hexagon
 * "fleet" mark. Original artwork; deliberately distinct from Grafana's orange.
 */
export const BRAND = {
  teal: '#14B8A6',
  blue: '#3B6FE0',
} as const;

const svgDataUrl = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

/** The plugin logo (same artwork as src/img/logo.svg). */
export const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs><linearGradient id="cfm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14B8A6"/><stop offset="1" stop-color="#3B6FE0"/></linearGradient></defs><path d="M16 2.8 27.4 9.4v13.2L16 29.2 4.6 22.6V9.4Z" fill="none" stroke="url(#cfm)" stroke-width="2.2" stroke-linejoin="round"/><path d="M16 16 10.2 12.6M16 16l5.8-3.4M16 16v6.6" stroke="url(#cfm)" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="16" r="2.9" fill="url(#cfm)"/><circle cx="10" cy="12.5" r="2" fill="url(#cfm)"/><circle cx="22" cy="12.5" r="2" fill="url(#cfm)"/><circle cx="16" cy="23" r="2" fill="url(#cfm)"/></svg>`;

export const logoDataUrl = svgDataUrl(logoSvg);

/** Pipeline type mark for Alloy configuration: two interlocking rings. */
export const alloyMarkDataUrl = svgDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${BRAND.teal}"/><stop offset="1" stop-color="${BRAND.blue}"/></linearGradient></defs><circle cx="9" cy="12" r="5.6" fill="none" stroke="url(#g)" stroke-width="2.4"/><circle cx="15" cy="12" r="5.6" fill="none" stroke="url(#g)" stroke-width="2.4"/></svg>`
);

/** Pipeline type mark for OpenTelemetry Collector configuration: braces around a dot. */
export const otelMarkDataUrl = svgDataUrl(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="none" stroke="${BRAND.blue}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4.5c-2 0-3 1-3 3v2.2c0 1.2-.7 2.3-2 2.3 1.3 0 2 1.1 2 2.3v2.2c0 2 1 3 3 3"/><path d="M16 4.5c2 0 3 1 3 3v2.2c0 1.2.7 2.3 2 2.3-1.3 0-2 1.1-2 2.3v2.2c0 2-1 3-3 3"/></g><circle cx="12" cy="12" r="2.6" fill="${BRAND.teal}"/></svg>`
);
