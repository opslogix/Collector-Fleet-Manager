/**
 * Operating-system glyphs for the Inventory's OS column. Simple original
 * drawings, bundled with the plugin; mid-tone fills read on light and dark themes.
 */
const svgDataUrl = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

/** A penguin: body, belly, eyes, beak and feet. */
const linux = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><ellipse cx="12" cy="13.2" rx="6.6" ry="8.6" fill="#5B6573"/><ellipse cx="12" cy="15" rx="4.4" ry="6" fill="#E9EDF2"/><circle cx="10.1" cy="8.6" r="1.25" fill="#E9EDF2"/><circle cx="13.9" cy="8.6" r="1.25" fill="#E9EDF2"/><circle cx="10.3" cy="8.8" r=".55" fill="#1F242B"/><circle cx="13.7" cy="8.8" r=".55" fill="#1F242B"/><path d="M10.6 10.6h2.8L12 12.3Z" fill="#F2B233"/><ellipse cx="8.6" cy="21.6" rx="2.4" ry="1.1" fill="#F2B233"/><ellipse cx="15.4" cy="21.6" rx="2.4" ry="1.1" fill="#F2B233"/></svg>`;

/** An apple with a leaf and a bite. */
const darwin = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 7.4c-1.4-1-3.2-1.5-4.8-.9C4.6 7.4 3.6 10.6 4.4 14c.8 3.4 3 6.9 5.2 6.9.9 0 1.5-.5 2.4-.5s1.5.5 2.4.5c1.9 0 3.7-2.6 4.6-5.3a3.6 3.6 0 0 1-.6-6.6c-.9-1.4-2.4-2.1-3.8-2.1-1 0-1.9.3-2.6.5Z" fill="#7C8794"/><path d="M12.3 6.6c.1-2 1.5-3.6 3.5-3.9-.1 2-1.6 3.6-3.5 3.9Z" fill="#7C8794"/></svg>`;

/** Four window panes. */
const windows = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="#3D8FD1"><rect x="3" y="3" width="8.4" height="8.4" rx=".8"/><rect x="12.6" y="3" width="8.4" height="8.4" rx=".8"/><rect x="3" y="12.6" width="8.4" height="8.4" rx=".8"/><rect x="12.6" y="12.6" width="8.4" height="8.4" rx=".8"/></g></svg>`;

export const OS_ICONS: Record<string, string> = {
  linux: svgDataUrl(linux),
  darwin: svgDataUrl(darwin),
  windows: svgDataUrl(windows),
};
