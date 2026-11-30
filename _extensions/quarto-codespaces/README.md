# quarto-codespaces

A Quarto extension that turns a few code blocks into a small VS Code-style editor
on your page: a file explorer, tabs, a Run button and a console. Readers edit and
run real Python and R in their browser ([Pyodide](https://pyodide.org/) and
[webR](https://docs.r-wasm.org/webr/)), and files import each other as they would
on a computer. Notes on lines and files can make a guided walkthrough of a whole
project.

**Documentation, with live examples:** <https://cnsodano.github.io/quarto-codespaces/>

## Use it

Add the filter to `_quarto.yml` (or to one page's YAML header):

```yaml
filters:
  - quarto-codespaces
```

Then write a div with code blocks that have file names:

````markdown
::: {.codespace}

```{.python filename="main.py"}
from helpers import greet

print(greet("reader"))
```

```{.python filename="helpers.py"}
def greet(name):
    return f"Hello, {name}!"
```

:::
````

Use `{.python}` / `{.r}` with the dot. Without it, `{python}` / `{r}` is an
executable cell that runs when the page is rendered.

Pages without a `.codespace` div are unaffected. In formats other than HTML,
each codespace is shown as its files in ordinary code blocks.

## Update

```bash
quarto update cnsodano/quarto-codespaces
```

Source, issues and changes: <https://github.com/cnsodano/quarto-codespaces>
