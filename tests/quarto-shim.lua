--[[
Test harness: run the quarto-codespaces extension filter with plain pandoc.

Quarto isn't needed for the component's tests; this wrapper provides the small
part of Quarto's Lua API the filter uses (quarto.doc.*, quarto.log.*) and turns
the html dependency into <script>/<link> tags in the page header.

  pandoc -s fixture.md --lua-filter quarto-shim.lua -o out/fixture.html
--]]
local here = pandoc.path.directory(PANDOC_SCRIPT_FILE)
local ext_dir = pandoc.path.normalize(pandoc.path.join({ here, "..", "_extensions", "quarto-codespaces" }))

local deps = {}
quarto = {
  doc = {
    input_file = PANDOC_STATE.input_files[1],
    is_format = function(f)
      if f == "html:js" or f == "html" then return FORMAT:match("html") ~= nil end
      return FORMAT == f
    end,
    add_html_dependency = function(dep) table.insert(deps, dep) end,
  },
  log = {
    warning = function(msg) io.stderr:write("WARNING: " .. msg .. "\n") end,
  },
}

local filters = dofile(pandoc.path.join({ ext_dir, "quarto-codespaces.lua" }))

-- CW_QUARTO_WRAP=1 reproduces what Quarto does to code blocks with filename=
-- when a filter runs after its AST passes: each becomes
--   Div.code-with-filename > [Div.code-with-filename-file > Plain(Strong(name)), CodeBlock]
-- with the filename attribute removed. The filter must still find the files.
if os.getenv("CW_QUARTO_WRAP") == "1" then
  table.insert(filters, 1, {
    CodeBlock = function(cb)
      local name = cb.attributes.filename
      if not name then return nil end
      cb.attributes.filename = nil
      return pandoc.Div({
        pandoc.Div({ pandoc.Plain({ pandoc.Strong({ pandoc.Str(name) }) }) },
          pandoc.Attr("", { "code-with-filename-file" })),
        cb,
      }, pandoc.Attr("", { "code-with-filename" }))
    end,
  })
end

-- Served from the repository root, so reference resources by absolute URL.
local function add_headers(meta)
  local tags = {}
  for _, dep in ipairs(deps) do
    for _, css in ipairs(dep.stylesheets or {}) do
      table.insert(tags, string.format('<link rel="stylesheet" href="/_extensions/quarto-codespaces/%s">', css))
    end
    for _, js in ipairs(dep.scripts or {}) do
      table.insert(tags, string.format('<script src="/_extensions/quarto-codespaces/%s"></script>', js))
    end
  end
  local includes = meta["header-includes"] or pandoc.MetaList({})
  if pandoc.utils.type(includes) ~= "List" then includes = pandoc.MetaList({ includes }) end
  for _, t in ipairs(tags) do includes:insert(pandoc.MetaBlocks({ pandoc.RawBlock("html", t) })) end
  meta["header-includes"] = includes
  return meta
end

table.insert(filters, { Meta = add_headers })
return filters
