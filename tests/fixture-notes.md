---
title: quarto-codespaces notes, walkthrough and layout fixture
---

```{=html}
<button id="toggle-dark" onclick="document.body.classList.toggle('quarto-dark')">Toggle dark</button>
<style>body{max-width:1000px;margin:1rem auto;font-family:system-ui;} body.quarto-dark{background:#111827;color:#ddd}</style>
```

## Walkthrough across two files, with every step type

::: {.codespace #tour}

```{.python filename="main.py" open="true"}
from helpers import greet                # <1>

names = ["Ada", "Grace"]
for name in names:                       # <3>
    print(greet(name))                   # <3>
```

1. []{title="Imports"} `greet` comes from **helpers.py**, the other file.

```{.python filename="helpers.py" readonly="true"}
def greet(name):                         # <2>
    return f"Hello, {name}!"             # <6>
```

2. []{.inline} defined here, used in main.py
3. []{.footnote} Loop over the names and print a greeting for each.
4. []{.run file="main.py" title="Run it"} Press **Next** once you've seen the output.
5. []{.console} Each name got its own line.
6. []{.pinned .inline} an f-string fills in the name

:::

## Pinned notes on adjacent lines (read-only, no walkthrough)

::: {.codespace #pins readonly="true" runnable="false"}

```{.python filename="config.py"}
BASE = "https://example.org/api"        # <1>
TIMEOUT = 30                            # <2>
RETRIES = 3                             # <3>
```

1. []{.pinned} Where every request goes. A longer note, to check that two popovers on neighbouring lines are pushed apart instead of overlapping.
2. []{.pinned} Seconds to wait.
3. []{.pinned .footnote} How many times to retry. See also [the top of this page](#toggle-dark).

:::

## Collapsed explorer

::: {.codespace #collapsed tree="collapsed"}

```{.python filename="a.py"}
print("a")
```

```{.python filename="b.py"}
print("b")
```

:::

## Editor first: explorer and console start collapsed

::: {.codespace #ed-collapsed tree="collapsed" console="collapsed"}

```{.python filename="only.py"}
print("the only file")
```

:::

## Just an editor: no explorer, no console

::: {.codespace #ed-only tree="hide" console="none"}

```{.python filename="one.py"}
print("one")
```

```{.python filename="two.py"}
print("two")
```

:::

## File badges for every kind of file

::: {.codespace #badges runnable="false" console="none"}

```{.python filename="main.py"}
print("hi")
```

```{.r filename="analysis.R"}
x <- 1
```

```{.json filename="data/response.json"}
{"status": "ok"}
```

```{.csv filename="data/table.csv"}
a,b
1,2
```

```{.markdown filename="README.md"}
# Readme
```

```{.markdown filename="notes.qmd"}
---
title: x
---
```

```{.sql filename="query.sql"}
select 1;
```

```{.js filename="app.js"}
console.log(1)
```

```{.make filename="Makefile"}
all:
	echo hi
```

```{.yaml filename="config.yaml"}
a: 1
```

```{.text filename="notes.txt"}
plain text
```

:::

## No notes (unchanged behaviour)

::: {.codespace #plain}

```{.python filename="main.py"}
x = 1  # an ordinary comment, not a marker
print(x)
```

:::

## Side by side, sticky

:::: {.qcs-columns #cols-side editor="left" sticky="true"}

::: {.codespace #side notes="inline"}

```{.python filename="main.py"}
total = 0                                # <1>
for i in range(5):
    total += i                           # <2>
print(total)
```

1. start at zero
2. add each number

:::

### The prose column

This text scrolls while the editor stays in view.

```{=html}
<div style="height: 1400px; background: repeating-linear-gradient(#0000 0 38px, #8881 38px 40px)"></div>
```

End of the prose column.

::::

## Side by side, with text above the codespace

:::: {.qcs-columns #cols-intro editor="right"}

::: {.qcs-editor-column}
#### Try it yourself

Edit the list and press **Run**. This text scrolls away; the codespace stays.

::: {.codespace #side-intro}

```{.python filename="main.py"}
names = ["Ada", "Grace"]
print(len(names))
```

:::
:::

The prose column for the second layout.

```{=html}
<div style="height: 1400px; background: repeating-linear-gradient(#0000 0 38px, #8881 38px 40px)"></div>
```

End of the second prose column.

::::

## After the columns

The end.

## Explorer notes

::: {.codespace #explore tree="collapsed" runnable="false"}

```{.python filename="main.py" open="true"}
from utils.a import A                    # <2>
```

```{.python filename="utils/a.py"}
A = 1
```

```{.python filename="utils/b.py"}
B = 2
```

1. []{.explorer} Every file in the project is listed here.
2. The import.
3. []{filenames="utils/a.py,utils/b.py" title="Helpers"} Both helpers live in **utils**.
4. []{filenames="utils/a.py" open="utils/a.py"} Open `a.py` from the explorer.
5. []{.explorer .footnote} A footnote about the explorer.
6. []{.pinned filenames="main.py"} The script you run. A longer note, to check that it wraps inside the narrow explorer.
7. []{.pinned .footnote filenames="utils/b.py"} Not used yet.

:::

## Several steps on one line

::: {.codespace #revisit runnable="false"}

```{.python filename="main.py"}
a = 1                                    # <1> # <3>
b = 2                                    # <2> # <4>
```

1. First visit to line 1.
2. Line 2.
3. Back to line 1.
4. []{.pinned} A pinned note on a line that is also step 2.

:::
