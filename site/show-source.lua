--[[
show-source.lua (this site only, not part of the extension): fills a code
block from a file, so a demo's markdown is written once and both shown and
rendered:

  ```{.markdown .demo-source file="demos/x.md"}
  ```

  {{< include demos/x.md >}}

The empty code block gets the file's text; the include renders it.
--]]

-- The directory of the page being rendered (file= is relative to it).
local function page_dir()
  return pandoc.path.directory(quarto.doc.input_file)
end

return {
  {
    CodeBlock = function(block)
      local file = block.attributes.file
      if not (file and block.classes:includes("demo-source")) then return nil end
      local fh = io.open(pandoc.path.join({ page_dir(), file }), "r")
      if not fh then error("show-source: can't read " .. file, 0) end
      local text = fh:read("a"):gsub("%s+$", "")
      fh:close()
      block.text = text
      block.attributes.file = nil
      return block
    end,
  },
}
