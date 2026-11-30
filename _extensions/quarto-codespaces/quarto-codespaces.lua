--[[
quarto-codespaces.lua — turns

  ::: {.codespace #my-id session="fresh" readonly="false"}
  ```{.r filename="main.R"}
  ...
  ```
  ```{.r .setup}
  # hidden code run before the user's file
  ```
  :::

into a <quarto-codespace> element (VS Code-style file tree + editor + console,
see lib/ in the repository) with a JSON config, plus a plain-code fallback that is
shown when JavaScript is unavailable and in non-HTML formats.

Files can also come from a directory next to the .qmd:

  ::: {.codespace #my-id src="codespaces/my-id/"}
  :::

with an optional codespace.yml in that directory:

  open: main.py
  readonly: [utils/helpers.py]
  hidden: [data/secret.csv]
  setup: [setup.py]          # run before user code, never shown

Notes and walkthroughs: a `# <n>` marker at the end of a code line ties it
to note n, written as item n of an ordered list inside the div. A leading
empty span sets per-note options: []{.inline}, []{.footnote}, []{.popover},
[]{.pinned}, []{.run file="x.R"}, []{.console}, title="...", and for notes on
the file explorer []{.explorer} (the whole pane) or []{filenames="a.py,b.py"}
(those rows), with open="a.py" to open a file in that step.

A `::: {.qcs-columns editor="left" sticky="true"}` div around a workspace and
some prose lays them out side by side (see lib/columns.js).

IMPORTANT: use the `{.r}` / `{.python}` form for code blocks inside a
workspace. `{r}` / `{python}` (no dot) are *executable* knitr/Jupyter cells
and would run at render time.

How a Lua filter works: pandoc reads the document into a tree of elements
(Divs, CodeBlocks, lists, ...) and calls the functions in the table returned
at the end of this file for every element of that type, innermost first.
A function returns a replacement for the element, or nil to keep it.
--]]

local VERSION = "0.1.0"

-- The div attributes that configure a workspace (also allowed in codespace.yml).
local WORKSPACE_ATTRS = {
  "readonly", "runnable", "height", "console", "tree", "persist", "session",
  "open", "src", "r-packages", "python-packages", "notes", "wide", "editor-only",
}
-- Lua has no sets: a table whose keys are the members, each mapped to true.
local NOTE_STYLES = { popover = true, inline = true, footnote = true }
-- language class of a setup block -> runtime language
local SETUP_LANGS = { r = "r", R = "r", python = "python", py = "python" }
-- file extension -> language (lib/editor.js has the same table)
local EXT_LANG = { r = "r", R = "r", py = "python", json = "json", md = "markdown",
                   qmd = "markdown", csv = "csv", txt = "text" }

-- ---------------------------------------------------------------------------
-- helpers
-- ---------------------------------------------------------------------------
-- Is the output HTML with JavaScript? (Otherwise only the fallback is used.)
-- `quarto` only exists when Quarto runs the filter, not plain pandoc.
local function is_html()
  if quarto and quarto.doc and quarto.doc.is_format then
    return quarto.doc.is_format("html:js")
  end
  return FORMAT:match("html") ~= nil
end

-- Print a warning during the render (it continues).
local function warn(msg)
  if quarto and quarto.log and quarto.log.warning then
    quarto.log.warning("[quarto-codespaces] " .. msg)
  else
    io.stderr:write("[quarto-codespaces] WARNING: " .. msg .. "\n")
  end
end

-- Problems an author must fix (broken note numbering, an inline note on a line
-- that already has a comment) stop the render with a clear message.
local function fail(msg)
  error("[quarto-codespaces] " .. msg, 0)
end

-- ---------------------------------------------------------------------------
-- note markers: `code  # <3>` (also `// <3>` and `-- <3>`)
-- ---------------------------------------------------------------------------
local MARKER_PATTERNS = {
  "^(.-)%s*#%s*<(%d+)>%s*$",
  "^(.-)%s*//%s*<(%d+)>%s*$",
  "^(.-)%s*%-%-%s*<(%d+)>%s*$",
}

-- Remove markers from `content`; returns the clean text and {n = {line, ...}}.
local function strip_markers(content)
  local out, found, lineno = {}, {}, 0
  -- keep a trailing newline's empty last line out of the count
  local text = content
  local trailing = text:sub(-1) == "\n"
  if trailing then text = text:sub(1, -2) end
  for line in (text .. "\n"):gmatch("(.-)\n") do
    lineno = lineno + 1
    -- A line can belong to several steps: `x  # <2> # <5>`. Each pass takes
    -- the last marker off the end, until there are none left.
    local stripped = true
    while stripped do
      stripped = false
      for _, pat in ipairs(MARKER_PATTERNS) do
        local code, n = line:match(pat)
        if code then
          line = code
          n = tonumber(n)
          found[n] = found[n] or {}
          -- the same number twice on one line counts once
          if found[n][#found[n]] ~= lineno then table.insert(found[n], lineno) end
          stripped = true
          break
        end
      end
    end
    table.insert(out, line)
  end
  return table.concat(out, "\n") .. (trailing and "\n" or ""), found
end

-- Does this R/Python line already contain a `#` comment (outside strings)?
local function has_hash_comment(line)
  local quote, i = nil, 1
  while i <= #line do
    local c = line:sub(i, i)
    if quote then
      if c == "\\" then i = i + 1
      elseif c == quote then quote = nil end
    elseif c == "'" or c == '"' then
      quote = c
    elseif c == "#" then
      return true
    end
    i = i + 1
  end
  return false
end

-- An attribute value as true/false: "true"/"yes"/"1" or "false"/"no"/"0".
-- Missing or anything else: `default`.
local function to_bool(v, default)
  if v == nil then return default end
  v = tostring(v):lower()
  if v == "true" or v == "yes" or v == "1" then return true end
  if v == "false" or v == "no" or v == "0" then return false end
  return default
end

-- "dplyr, ggplot2" -> { "dplyr", "ggplot2" } (commas and/or spaces between).
local function split_list(s)
  local out = {}
  if not s then return out end
  for item in tostring(s):gmatch("[^,%s]+") do table.insert(out, item) end
  return out
end

-- Does element `el` have the class `cls`?
local function has_class(el, cls)
  for _, c in ipairs(el.classes) do if c == cls then return true end end
  return false
end

-- A file's language from its extension ("main.R" -> "r"); unknown: "text".
-- (In Lua patterns `%` escapes: "%.([%w]+)$" is a dot, then letters/digits
-- up to the end, captured.)
local function lang_from_path(path)
  local ext = path:match("%.([%w]+)$")
  return (ext and EXT_LANG[ext]) or "text"
end

-- "./a\\b.R" or "/a/b.R" -> "a/b.R": forward slashes, no leading "./" or "/".
local function normalize_path(p)
  p = p:gsub("\\", "/"):gsub("^%./", ""):gsub("^/+", "")
  return p
end

-- The directory of the document being rendered (src= paths are relative to it).
local function document_dir()
  local input = (quarto and quarto.doc and quarto.doc.input_file) or PANDOC_STATE.input_files[1]
  if not input or input == "-" then return "." end
  return pandoc.path.directory(input)
end

-- A file's text, or nil if it can't be opened.
local function read_file(path)
  local fh = io.open(path, "rb")
  if not fh then return nil end
  local content = fh:read("a")
  fh:close()
  -- Normalize Windows (CRLF) and old Mac (CR) line endings: git on Windows
  -- checks files out with CRLF, and R's parser rejects a stray \r.
  return (content:gsub("\r\n", "\n"):gsub("\r", "\n"))
end

-- Is `path` a directory? (Listing it works only for directories; pcall
-- catches the error instead of stopping the render.)
local function is_dir(path)
  return (pcall(pandoc.system.list_directory, path))
end

-- Recursively list files under `dir`, returning paths relative to it.
local function list_files(dir, prefix, out)
  out = out or {}
  prefix = prefix or ""
  local entries = pandoc.system.list_directory(dir)
  table.sort(entries)
  for _, name in ipairs(entries) do
    if name:sub(1, 1) ~= "." and name ~= "__pycache__" then
      local full = pandoc.path.join({ dir, name })
      local rel = prefix == "" and name or (prefix .. "/" .. name)
      if is_dir(full) then
        list_files(full, rel, out)
      else
        table.insert(out, rel)
      end
    end
  end
  return out
end

-- A codespace.yml value as plain text.
local function meta_string(v)
  if type(v) == "boolean" then return tostring(v) end
  return pandoc.utils.stringify(v)
end

-- A codespace.yml value that's one path or a list of paths, as a list of paths.
local function meta_list(v)
  local out = {}
  if v == nil then return out end
  if pandoc.utils.type(v) == "List" then
    for _, x in ipairs(v) do table.insert(out, normalize_path(meta_string(x))) end
  else
    table.insert(out, normalize_path(meta_string(v)))
  end
  return out
end

-- { "a", "b" } -> { a = true, b = true }, so `s[x]` asks "is x in the list?".
local function set_of(list)
  local s = {}
  for _, x in ipairs(list) do s[x] = true end
  return s
end

-- Read files (and codespace.yml) from a directory relative to the document.
-- Returns three tables: the files, the setup code, and workspace options.
local function load_src_dir(src)
  local dir = pandoc.path.normalize(pandoc.path.join({ document_dir(), src }))
  if not is_dir(dir) then
    warn("src directory not found: " .. dir)
    return {}, {}, {}
  end
  local opts, files, setup = {}, {}, {}
  local yml = read_file(pandoc.path.join({ dir, "codespace.yml" }))
  local meta = {}
  if yml then
    -- let pandoc parse the YAML, as the metadata block of a tiny document
    meta = pandoc.read("---\n" .. yml .. "\n---\n", "markdown").meta
  end
  local readonly = set_of(meta_list(meta.readonly))
  local hidden = set_of(meta_list(meta.hidden))
  local setup_files = set_of(meta_list(meta.setup))
  if meta.open then opts.open = normalize_path(meta_string(meta.open)) end
  -- Workspace-level options may also live in codespace.yml (div attributes win).
  -- `readonly` is special: a list there means "these files", a boolean means all
  -- (a single path is a list of one, handled by the `readonly` set above).
  for _, key in ipairs(WORKSPACE_ATTRS) do
    local v = meta[key]
    if key ~= "open" and key ~= "src" and v ~= nil and pandoc.utils.type(v) ~= "List"
        and not (key == "readonly" and type(v) ~= "boolean") then
      opts[key] = meta_string(v)
    end
  end
  if opts.readonly then readonly = {} end -- the whole workspace is read-only
  for _, rel in ipairs(list_files(dir)) do
    if rel ~= "codespace.yml" then
      local content = read_file(pandoc.path.join({ dir, rel })) or ""
      if setup_files[rel] then
        local lang = lang_from_path(rel)
        if SETUP_LANGS[lang] then
          table.insert(setup, { lang = SETUP_LANGS[lang], code = content })
        else
          warn("setup file must be .R or .py: " .. rel)
        end
      else
        table.insert(files, {
          path = rel,
          content = content,
          readonly = readonly[rel] or false,
          hidden = hidden[rel] or false,
        })
      end
    end
  end
  return files, setup, opts
end

-- A Lua table as JSON text that's safe inside an HTML <script> element.
local function json_for_html(tbl)
  local s = pandoc.json.encode(tbl)
  -- Keep the JSON from terminating the <script> element early.
  s = s:gsub("</", "<\\/"):gsub("<!%-%-", "<\\!--")
  return s
end

-- Text that's safe inside a double-quoted HTML attribute.
local function html_escape_attr(s)
  return (tostring(s):gsub("&", "&amp;"):gsub('"', "&quot;"):gsub("<", "&lt;"))
end

local counter = 0 -- workspaces seen so far (for ids of workspaces without one)
local dependency_added = false

-- Ask Quarto to add the component's JS and CSS to this page (once, and only
-- on pages that have a workspace).
local function add_dependency()
  if dependency_added then return end
  dependency_added = true
  if quarto and quarto.doc and quarto.doc.add_html_dependency then
    quarto.doc.add_html_dependency({
      name = "quarto-codespaces",
      version = VERSION,
      scripts = { "resources/quarto-codespaces.js" },
      stylesheets = { "resources/quarto-codespaces.css" },
    })
  end
end

-- ---------------------------------------------------------------------------
-- main transform
-- ---------------------------------------------------------------------------
-- A ::: {.codespace} div -> the <quarto-codespace> element (or, for
-- formats other than HTML, just the fallback). Returns nil for other divs.
local function workspace(div)
  if not has_class(div, "codespace") then return nil end
  counter = counter + 1
  local attrs = div.attributes
  -- `a and b or c` is Lua's "if a then b else c"
  local id = div.identifier ~= "" and div.identifier or ("codespace-" .. counter)

  local files, setup, src_opts = {}, {}, {}
  if attrs.src then
    files, setup, src_opts = load_src_dir(attrs.src)
  end
  -- A workspace option: the div's attribute, else codespace.yml's.
  local function opt(key) return attrs[key] or src_opts[key] end

  local by_path = {} -- path -> its position in `files`
  for i, f in ipairs(files) do by_path[f.path] = i end

  local open = opt("open")

  -- One code block inside the div: a file, or hidden setup code.
  local function add_block(block, wrapper_filename)
    local filename = block.attributes.filename or wrapper_filename
    if has_class(block, "setup") or has_class(block, "qcs-setup") then
      local lang
      for _, c in ipairs(block.classes) do lang = lang or SETUP_LANGS[c] end
      if lang then
        table.insert(setup, { lang = lang, code = block.text })
      else
        warn(id .. ": setup block needs a language class, e.g. {.r .setup} or {.python .setup}")
      end
    elseif filename then
      local path = normalize_path(filename)
      local f = {
        path = path,
        content = block.text,
        readonly = to_bool(block.attributes.readonly, false),
        hidden = to_bool(block.attributes.hidden, false),
      }
      if to_bool(block.attributes.open, false) then open = path end
      if by_path[path] then
        files[by_path[path]] = f -- inline block overrides a src file
      else
        table.insert(files, f)
        by_path[path] = #files
      end
    else
      warn(id .. ": code block without filename= ignored (add filename=\"...\" or .setup)")
    end
  end

  local note_items = {} -- {n, blocks}
  -- A numbered list inside the div: its items are notes. Pandoc keeps only
  -- the list's first number, so item i is note start + i - 1.
  local function add_list(list)
    local start = list.start or (list.listAttributes and list.listAttributes.start) or 1
    for i, item in ipairs(list.content) do
      table.insert(note_items, { n = start + i - 1, blocks = item })
    end
  end

  -- Go through the div's contents, collecting files, setup code and notes.
  -- Code blocks may arrive wrapped: Quarto turns a block with filename= into
  -- Div.code-with-filename > [Div.code-with-filename-file (the label), CodeBlock]
  -- when this filter runs after Quarto's own AST passes. The extension asks to
  -- run at pre-ast so that normally doesn't happen, but nested Divs are
  -- searched anyway (`nested`), taking the filename from such a label.
  local function visit(blocks, nested, wrapper_filename)
    for _, block in ipairs(blocks) do
      if block.t == "CodeBlock" then
        add_block(block, wrapper_filename)
      elseif block.t == "OrderedList" then
        add_list(block)
      elseif block.t == "Div" then
        if has_class(block, "code-with-filename-file") then
          -- the filename label Quarto adds; not content
        else
          local fname = wrapper_filename
          if has_class(block, "code-with-filename") then
            for _, child in ipairs(block.content) do
              if child.t == "Div" and has_class(child, "code-with-filename-file") then
                fname = pandoc.utils.stringify(child)
              end
            end
          end
          visit(block.content, true, fname)
        end
      elseif block.t ~= "Null" and not nested then
        warn(id .. ": only code blocks and numbered note lists are allowed inside a .codespace div; other content ignored")
      end
    end
  end
  visit(div.content, false, nil)

  if #files == 0 then
    warn(id .. ": codespace has no files")
  end

  -- ----- notes and walkthrough steps ------------------------------------------
  local default_style = opt("notes") or "popover"
  if not NOTE_STYLES[default_style] then
    fail(id .. ': notes="' .. default_style .. '" must be popover, inline or footnote')
  end
  -- Take the `# <n>` markers out of every file, remembering where they were.
  local markers = {} -- n -> {path, lines}
  for _, f in ipairs(files) do
    local clean, found = strip_markers(f.content)
    f.content = clean
    for n, lines in pairs(found) do
      if markers[n] and markers[n].path ~= f.path then
        fail(string.format("%s: marker <%d> is used in both %s and %s; one note can only point at lines in one file",
          id, n, markers[n].path, f.path))
      end
      markers[n] = markers[n] or { path = f.path, lines = {} }
      for _, l in ipairs(lines) do table.insert(markers[n].lines, l) end
    end
  end
  for _, m in pairs(markers) do table.sort(m.lines) end

  -- Check each note against the markers, and read its options.
  local notes, bodies, seen = {}, {}, {} -- notes for the config; n -> note body; n -> true
  for _, item in ipairs(note_items) do
    local n = item.n
    if seen[n] then
      fail(string.format("%s: two notes are numbered %d. Pandoc only keeps a list's first number " ..
        "(\"1. 2. 4.\" is read as 1, 2, 3), so check for a skipped number.", id, n))
    end
    seen[n] = true
    local blocks = item.blocks
    local note = { n = n, style = default_style, pinned = false, kind = "lines" }
    local explicit_style = false -- set on the note itself, not inherited from notes="..."
    -- options: a leading empty span, e.g. []{.inline .pinned title="..."}
    local first = blocks[1]
    if first and (first.t == "Plain" or first.t == "Para") and first.content[1]
        and first.content[1].t == "Span" and #first.content[1].content == 0 then
      local span = first.content[1]
      for _, c in ipairs(span.classes) do
        if NOTE_STYLES[c] then note.style = c; explicit_style = true
        elseif c == "pinned" then note.pinned = true
        elseif c == "run" then note.kind = "run"
        elseif c == "console" then note.kind = "console"
        elseif c == "explorer" then note.kind = "explorer"
        else warn(string.format("%s: note %d: unknown option .%s", id, n, c)) end
      end
      if span.attributes.title then note.title = span.attributes.title end
      if span.attributes.file then note.file = normalize_path(span.attributes.file) end
      -- explorer notes: filenames= (implies .explorer; without it, the whole pane) and open=
      if span.attributes.filenames then
        note.kind = "explorer"
        note.files = {}
        for p in tostring(span.attributes.filenames):gmatch("[^,]+") do
          p = p:match("^%s*(.-)%s*$")
          if p ~= "" then table.insert(note.files, normalize_path(p)) end
        end
      end
      if span.attributes.open then note.open = normalize_path(span.attributes.open) end
      first.content:remove(1)
      while first.content[1] and (first.content[1].t == "Space" or first.content[1].t == "SoftBreak") do
        first.content:remove(1)
      end
    end
    local m = markers[n]
    if note.kind == "lines" then
      if not m then
        fail(string.format("%s: note %d has no `# <%d>` marker in any file. Add the marker, mark the note " ..
          "[]{.run} or []{.console}, or check the list numbering (pandoc reads \"1. 2. 4.\" as 1, 2, 3).", id, n, n))
      end
      note.path, note.lines = m.path, m.lines
      local f = files[by_path[m.path]]
      if f.hidden then
        fail(string.format("%s: note %d points at %s, which is hidden=\"true\"; notes need a visible file", id, n, m.path))
      end
      if note.style == "inline" then
        -- the note's first line (it's drawn at the end of that line)
        local lines = {}
        for l in (f.content .. "\n"):gmatch("(.-)\n") do table.insert(lines, l) end
        local line = lines[m.lines[1]] or ""
        local lang = lang_from_path(m.path)
        if (lang == "r" or lang == "python") and has_hash_comment(line) then
          fail(string.format("%s: note %d is an inline note, but %s line %d already has a comment:\n    %s\n" ..
            "Remove that comment, move the marker, or use []{.popover} / []{.footnote} for this note.",
            id, n, m.path, m.lines[1], line))
        end
      end
    else
      if m then
        warn(string.format("%s: note %d is a .%s step, so its `<%d>` marker is ignored", id, n, note.kind, n))
      end
      -- An inline note is drawn at the end of a code line; console and
      -- explorer notes have no line. Inherited from notes="inline": a popover.
      if note.style == "inline" then
        if explicit_style then
          fail(string.format("%s: note %d: a .%s note can't be .inline (it isn't on a code line); " ..
            "use []{.popover} or []{.footnote}", id, n, note.kind))
        end
        note.style = "popover"
      end
      if note.pinned and note.kind ~= "explorer" then
        fail(string.format("%s: note %d: a .%s step can't be pinned", id, n, note.kind))
      end
      if note.file and not by_path[note.file] then
        fail(string.format("%s: note %d: file=\"%s\" is not a file in this codespace", id, n, note.file))
      end
    end
    if note.kind == "explorer" then
      note.files = note.files or {}
      if opt("tree") == "hide" or to_bool(opt("editor-only"), false) then
        fail(string.format("%s: note %d targets the explorer, but this codespace has none " ..
          "(tree=\"hide\" or editor-only=\"true\")", id, n))
      end
      -- filenames= and open= must name visible files
      local check = {}
      for _, p in ipairs(note.files) do table.insert(check, { "filenames", p }) end
      if note.open then table.insert(check, { "open", note.open }) end
      for _, c in ipairs(check) do
        local f = files[by_path[c[2]] or 0]
        if not f then
          fail(string.format("%s: note %d: %s=\"%s\" is not a file in this codespace", id, n, c[1], c[2]))
        elseif f.hidden then
          fail(string.format("%s: note %d: %s=\"%s\" is hidden=\"true\"; notes need a visible file", id, n, c[1], c[2]))
        end
      end
      if note.open and note.pinned then
        warn(string.format("%s: note %d is pinned (not a walkthrough step), so open= is ignored", id, n))
        note.open = nil
      end
    elseif note.open then
      warn(string.format("%s: note %d: open= only applies to .explorer / filenames= notes; ignored", id, n))
      note.open = nil
    end
    table.insert(notes, note)
    bodies[n] = pandoc.Div(blocks, pandoc.Attr("", { "qcs-note" }, { ["data-qcs-note"] = tostring(n) }))
  end
  for n, m in pairs(markers) do
    if not seen[n] then
      fail(string.format("%s: %s has a `<%d>` marker but there is no note %d. Add item %d to a numbered list " ..
        "in the codespace (pandoc reads \"1. 2. 4.\" as 1, 2, 3, so check the numbering).", id, m.path, n, n, n))
    end
  end
  table.sort(notes, function(a, b) return a.n < b.n end)

  -- Fallback: the visible files as ordinary code blocks with filename headers
  -- (shown without JavaScript, and the only output in non-HTML formats).
  local fallback = {}
  for _, f in ipairs(files) do
    if not f.hidden then
      local lang = lang_from_path(f.path)
      local cls = lang == "text" and {} or { lang == "markdown" and "markdown" or lang }
      table.insert(fallback, pandoc.CodeBlock(f.content, pandoc.Attr("", cls, { filename = f.path })))
    end
  end
  -- Notes: numbered in the fallback, in number order; the JS copies each body
  -- into its popover, inline comment or footnote and drops the number.
  if #notes > 0 then
    local note_bodies = {}
    for _, note in ipairs(notes) do
      local d = bodies[note.n]
      table.insert(note_bodies, d)
      local num = pandoc.Span({ pandoc.Str(d.attributes["data-qcs-note"] .. ".") }, pandoc.Attr("", { "qcs-note-num" }))
      local b1 = d.content[1]
      if b1 and (b1.t == "Plain" or b1.t == "Para") then
        b1.content:insert(1, pandoc.Space())
        b1.content:insert(1, num)
      else
        d.content:insert(1, pandoc.Plain({ num }))
      end
    end
    table.insert(fallback, pandoc.Div(note_bodies, pandoc.Attr("", { "qcs-notes" })))
  end

  if not is_html() then
    return fallback
  end
  add_dependency()

  -- The settings the JavaScript reads (lib/workspace.js shows the shape).
  local config = {
    id = id,
    files = files,
    setup = setup,
    readonly = to_bool(opt("readonly"), false),
    runnable = to_bool(opt("runnable"), true),
    persist = to_bool(opt("persist"), true),
    height = opt("height") or "28rem",
    console = opt("console") or "open",
    tree = opt("tree") or "auto",
    editorOnly = to_bool(opt("editor-only"), false),
    session = opt("session") or "fresh",
    packages = { r = split_list(opt("r-packages")), python = split_list(opt("python-packages")) },
    notes = notes,
  }
  if open then config.open = normalize_path(open) end

  local blocks = {
    pandoc.RawBlock("html", string.format(
      '<quarto-codespace id="%s">\n<script type="application/json" class="qcs-config">%s</script>',
      html_escape_attr(id), json_for_html(config))),
    pandoc.Div(fallback, pandoc.Attr("", { "qcs-fallback" })),
    pandoc.RawBlock("html", "</quarto-codespace>"),
  }
  -- Wrap it, so the widen button (lib/columns.js) can switch it between the
  -- text column (default) and the page width. Deliberately no `column-*`
  -- class: Quarto's quarto.js collapses the table of contents next to any
  -- element with one, whatever its actual width. The script sets up the
  -- page grid itself. Inside a .qcs-columns layout the wrapper is removed
  -- again (`columns` below).
  return pandoc.Div(blocks, pandoc.Attr("", { "qcs-wrap" }, {
    ["data-wide"] = tostring(to_bool(opt("wide"), false)),
  }))
end

-- ---------------------------------------------------------------------------
-- side-by-side layout: ::: {.qcs-columns editor="left|right" sticky="true"}
-- ---------------------------------------------------------------------------
-- Runs after the inner workspace has been replaced (pandoc walks bottom-up),
-- so the workspace is the run of blocks from `<quarto-codespace` to
-- `</quarto-codespace>`. It goes in one column and everything else in the other.
-- `column-page` lets Quarto set up the page grid for the wide state; the JS
-- shows it at body width until the reader presses the widen button.

-- A workspace's own widen wrapper (Div.qcs-wrap): in a columns layout the
-- columns widen instead, so add the wrapper's contents to `out` without it.
-- Returns true if `b` was such a wrapper.
local function unwrap(b, out)
  if b.t ~= "Div" or not has_class(b, "qcs-wrap") then return false end
  for _, x in ipairs(b.content) do table.insert(out, x) end
  return true
end

-- A ::: {.qcs-columns} div -> the two-column layout. Returns nil for other
-- divs, and (with a warning) when there's no workspace inside.
local function columns(div)
  if not has_class(div, "qcs-columns") then return nil end
  if not is_html() then return div.content end
  local ws, prose, depth = {}, {}, 0 -- the workspace's column, the other column
  -- Optional ::: {.qcs-editor-column} ::: holds everything for the workspace's
  -- column (e.g. a heading and intro text above the workspace), in order.
  -- Without it, only the workspace goes there and everything else is prose.
  local editor_col
  for _, b in ipairs(div.content) do
    if b.t == "Div" and has_class(b, "qcs-editor-column") then editor_col = b end
  end
  -- With .qcs-editor-column: all of it goes in the workspace's column, the rest is prose.
  if editor_col then
    local found = false
    for _, b in ipairs(editor_col.content) do
      if unwrap(b, ws) then
        found = true
      else
        if b.t == "RawBlock" and b.text:match("^<quarto%-codespace[%s>]") then found = true end
        table.insert(ws, b)
      end
    end
    for _, b in ipairs(div.content) do
      if b ~= editor_col then table.insert(prose, b) end
    end
    if not found then
      warn("qcs-columns: the .qcs-editor-column has no .codespace div inside; rendered as a normal div")
      return nil
    end
  end
  -- Without .qcs-editor-column: the blocks from `<quarto-codespace` to
  -- `</quarto-codespace>` go in the workspace's column (`depth` > 0 while
  -- inside one), everything else is prose.
  for _, b in ipairs(editor_col and {} or div.content) do
    if not unwrap(b, ws) then
      local raw = b.t == "RawBlock" and b.text or ""
      if raw:match("^<quarto%-codespace[%s>]") then depth = depth + 1 end
      table.insert(depth > 0 and ws or prose, b)
      if raw:match("</quarto%-codespace>%s*$") then depth = depth - 1 end
    end
  end
  if #ws == 0 then
    warn("qcs-columns: no .codespace div inside; rendered as a normal div")
    return nil
  end
  local a = div.attributes
  local editor = a.editor == "right" and "right" or "left"
  local attrs = {
    ["data-editor"] = editor,
    ["data-sticky"] = tostring(to_bool(a.sticky, true)),
    ["data-split"] = a.split or "50%",
    -- wide by default: in Quarto's text column (~800px at most, ~700px on a
    -- laptop) two columns are cramped or stack (review/done/quarto-codespaces-columns-stacking.md)
    ["data-wide"] = tostring(to_bool(a.wide, true)),
  }
  local classes = { "qcs-columns", "column-page" }
  for _, c in ipairs(div.classes) do if c ~= "qcs-columns" then table.insert(classes, c) end end
  return pandoc.Div({
    pandoc.Div(ws, pandoc.Attr("", { "qcs-col-editor" })),
    pandoc.Div(prose, pandoc.Attr("", { "qcs-col-prose" })),
  }, pandoc.Attr(div.identifier, classes, attrs))
end

-- The filter: pandoc calls this for every Div. Each function returns nil for
-- divs that aren't its own, so `or` tries the next one.
return {
  { Div = function(div) return workspace(div) or columns(div) end },
}
