/**
 * Small inline SVG icons, and the badge shown before each file name in the
 * explorer and the tabs. The icons are HTML strings, inserted with innerHTML.
 * They use `currentColor`, so they take the colour of the text around them.
 *
 * @module
 */

/** An SVG icon (16x16 drawing area) around the given shapes, drawn as lines. */
const svg = (body, size = 14) =>
  `<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const icons = {
  expand: svg('<path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/>'),
  shrink: svg('<path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4"/>'),
  play: svg('<path d="M4.5 3v10l8-5z" fill="currentColor" stroke="none"/>'),
  lock: svg('<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>', 12),
  chevron: svg('<path d="M6 4l4 4-4 4"/>', 12),
  chevronDown: svg('<path d="M4 6l4 4 4-4"/>', 12),
  folder: svg('<path d="M1.5 4.5a1 1 0 0 1 1-1h3.5l1.5 1.5h6a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z"/>'),
  close: svg('<path d="M4 4l8 8M12 4l-8 8"/>', 12),
  clear: svg('<circle cx="8" cy="8" r="6"/><path d="M4 12L12 4"/>'),
  reset: svg('<path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9"/><path d="M2.5 2.5v3h3"/>'),
  restart: svg('<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.5 2.5v3h-3"/>'),
  files: svg('<path d="M5 1.5h4.5l3 3v8h-7.5z"/><path d="M3 4v10.5h7"/>'),
};

// File badges: every file gets the same rounded rectangle (.qcs-file-badge in
// quarto-codespaces.css), filled one of four ways:
//   - Python and R: the language logo ("logo");
//   - JSON: "{ }" ("glyph"), drawn as an image because braces reach below the
//     text baseline, so as text they'd sit low in the box in every font.
//     The CSS draws both logos and glyphs as masks in the theme's colour;
//   - any other file with a 1-3 character extension: the extension in capitals
//     (CSV, MD, TXT, ...);
//   - no extension, or a longer one: an empty rectangle.
const BADGE_KIND = { python: "logo", r: "logo", json: "glyph" };

/** The text for a file's badge: its extension in capitals, or "" for none. */
function badgeLabel(path) {
  const name = path.split("/").pop();
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return ""; // no extension, or a dotfile like .Rprofile
  const ext = name.slice(dot + 1);
  return /^[A-Za-z0-9]{1,3}$/.test(ext) ? ext.toUpperCase() : "";
}

/** The badge HTML for the file at `path` in language `lang`. */
export function fileBadge(path, lang) {
  const kind = BADGE_KIND[lang];
  if (kind) return `<span class="qcs-file-badge qcs-file-${kind} qcs-lang-${lang}" aria-hidden="true"></span>`;
  const label = badgeLabel(path);
  if (!label) return `<span class="qcs-file-badge qcs-file-blank" aria-hidden="true"></span>`;
  // the label is only letters and digits, so it's safe to put in HTML as is
  return `<span class="qcs-file-badge qcs-lang-${lang}" aria-hidden="true"><span class="qcs-file-badge-txt">${label}</span></span>`;
}
