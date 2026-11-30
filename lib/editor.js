/**
 * The code editor, built on CodeMirror 6 (https://codemirror.net).
 *
 * CodeMirror separates the *view* (the editor on screen) from the *state* (a
 * document plus its undo history, selection and settings). Each workspace has
 * one view, and each file has its own state. Switching tabs swaps the state
 * shown in the view, so every file keeps its own undo history and cursor.
 * Features are added to a state as "extensions" (see createFileState).
 *
 * @module
 */
import { EditorView, basicSetup } from "codemirror";
import { EditorState, Prec, Compartment } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { StreamLanguage, syntaxHighlighting, indentUnit } from "@codemirror/language";
import { tagHighlighter, tags as t } from "@lezer/highlight";
import { python } from "@codemirror/lang-python";
import { json } from "@codemirror/lang-json";
import { r as rMode } from "@codemirror/legacy-modes/mode/r";

// R syntax: CodeMirror's older "legacy mode" for R, plus one change. It doesn't mark function calls (Python's parser does), so
// `print(x)` would be coloured differently in the two languages. Tag a name
// that's directly followed by "(" as a function call.
const r = {
  ...rMode,
  // Read the next token (word, number, ...) and return its style name.
  token(stream, state) {
    const style = rMode.token(stream, state);
    if (style === "variable" && stream.match(/^\s*\(/, false)) return "variableName.function";
    return style;
  },
};

// Token roles -> CSS classes (colours in quarto-codespaces.css, "Syntax colours").
// The roles follow the site's styling of quarto-live webR/Pyodide editors
// (css/code-blocks.css on feature/file-explorer): keywords and operators red,
// functions green, strings yellow, numbers purple, literals blue, variables
// white, everything else (brackets, separators) gray, comments small italic.
const highlighter = tagHighlighter([
  { tag: t.comment, class: "qcs-t-comment" },
  { tag: [t.string, t.special(t.string), t.regexp, t.character, t.escape], class: "qcs-t-string" },
  { tag: [t.number, t.integer, t.float], class: "qcs-t-number" },
  { tag: [t.bool, t.null, t.atom, t.literal], class: "qcs-t-constant" },
  {
    tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier, t.self],
    class: "qcs-t-keyword",
  },
  // all operators, incl. definition (=, <-), compare and "." / "$"
  { tag: t.operator, class: "qcs-t-operator" },
  {
    tag: [
      t.function(t.variableName),
      t.function(t.propertyName),
      t.function(t.definition(t.variableName)),
      t.standard(t.variableName),
    ],
    class: "qcs-t-function",
  },
  { tag: [t.className, t.typeName, t.namespace], class: "qcs-t-type" },
  { tag: t.propertyName, class: "qcs-t-property" },
  { tag: [t.definition(t.variableName), t.variableName], class: "qcs-t-name" },
  // brackets and separators are split so JSON can colour them like the JSON
  // viewer (.jse-bracket white, .jse-separator contrast blue)
  { tag: t.bracket, class: "qcs-t-punct qcs-t-bracket" },
  { tag: [t.separator, t.punctuation], class: "qcs-t-punct qcs-t-separator" },
  { tag: [t.meta, t.annotation, t.processingInstruction], class: "qcs-t-meta" },
  { tag: t.invalid, class: "qcs-t-invalid" },
]);

// File extension -> language name (the Lua filter has the same table).
const EXT_LANG = { r: "r", py: "python", json: "json", md: "markdown", qmd: "markdown", csv: "csv", txt: "text" };

/** The language of a file, from its extension ("main.R" -> "r"). Unknown: "text". */
export function langFromPath(path) {
  const ext = path.split(".").pop().toLowerCase();
  return EXT_LANG[ext] || "text";
}

// The languages that have a Run button.
export const RUNNABLE = new Set(["r", "python"]);

// Syntax support per language. Functions, so each file gets its own copy.
// Other languages get none (plain text).
const LANGUAGES = { python: () => python(), json: () => json(), r: () => StreamLanguage.define(r) };

// Colours come from CSS custom properties (see quarto-codespaces.css), so the
// editor follows Quarto's light/dark toggle without reconfiguring CodeMirror.
const theme = EditorView.theme({
  "&": {
    height: "100%",
    fontSize: "var(--qcs-font-size)",
    backgroundColor: "var(--qcs-editor-bg)",
    color: "var(--qcs-fg)",
  },
  ".cm-scroller": { fontFamily: "var(--qcs-mono)", lineHeight: "1.5" },
  ".cm-content": { caretColor: "var(--qcs-caret)" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--qcs-caret)" },
  ".cm-gutters": {
    backgroundColor: "var(--qcs-editor-bg)",
    color: "var(--qcs-gutter-fg)",
    borderRight: "1px solid var(--qcs-border-soft)",
  },
  ".cm-activeLine": { backgroundColor: "var(--qcs-active-line)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--qcs-active-line)", color: "var(--qcs-fg)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--qcs-selection) !important",
  },
  ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": {
    backgroundColor: "var(--qcs-bracket)",
    outline: "none",
  },
  ".cm-searchMatch": { backgroundColor: "var(--qcs-search)" },
  ".cm-panels": { backgroundColor: "var(--qcs-chrome-bg)", color: "var(--qcs-fg)" },
  ".cm-tooltip": {
    backgroundColor: "var(--qcs-chrome-bg)",
    color: "var(--qcs-fg)",
    border: "1px solid var(--qcs-border)",
  },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--qcs-accent)",
    color: "var(--qcs-accent-fg)",
  },
  "&.cm-focused": { outline: "none" },
});

// Read-only switching (the walkthrough locks every file while it runs).
// A Compartment is a slot in a state whose extensions can be swapped later.
export const lockCompartment = new Compartment();

/** The extensions that make a file read-only (true) or editable (false). */
export function lockExtensions(readonly) {
  return [
    EditorState.readOnly.of(readonly),
    EditorView.editable.of(!readonly),
    EditorView.contentAttributes.of({ "aria-label": readonly ? "Code editor (read-only)" : "Code editor" }),
  ];
}

/**
 * A new editor state for one file.
 * @param {{doc: string, lang: string, readonly: boolean, extra?: any,
 *          onChange: (text: string) => void, onRun: () => void}} o
 *   doc: the file's text; extra: more extensions (the file's notes);
 *   onChange: called with the new text after every edit;
 *   onRun: called on Ctrl/Cmd+Enter.
 */
export function createFileState({ doc, lang, readonly, extra = [], onChange, onRun }) {
  return EditorState.create({
    doc,
    extensions: [
      basicSetup,
      // Prec.highest: basicSetup binds Mod-Enter to "insert blank line".
      Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (onRun(), true), preventDefault: true }])),
      keymap.of([indentWithTab]),
      indentUnit.of(lang === "python" ? "    " : "  "),
      LANGUAGES[lang]?.() ?? [], // ?.() calls it only if it exists; ?? [] means "nothing"
      syntaxHighlighting(highlighter),
      theme,
      lockCompartment.of(lockExtensions(readonly)),
      extra,
      EditorView.updateListener.of((u) => {
        if (u.docChanged) onChange(u.state.doc.toString());
      }),
    ],
  });
}

/** The workspace's editor view, inside `parent`, starting with an empty document. */
export function createView(parent) {
  return new EditorView({ parent, state: EditorState.create({ doc: "" }) });
}
