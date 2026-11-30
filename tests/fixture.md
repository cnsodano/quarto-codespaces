---
title: quarto-codespaces test fixture
---

```{=html}
<button id="toggle-dark" onclick="document.body.classList.toggle('quarto-dark')">Toggle dark</button>
<style>body{max-width:1000px;margin:1rem auto;font-family:system-ui;} body.quarto-dark{background:#111827;color:#ddd}</style>
<!-- Page-wide rules copied from the site's css/top-level-styles.css and css/jse.css;
     the component must not be affected by them. -->
<style>ul li, ol li { margin-bottom: 0.5rem !important; } .cm-gutters { display: none !important; }</style>
```

## Python A — imports, hidden setup, read-only helper

::: {.codespace #py-a}

```{.python filename="main.py" open="true"}
from utils.helpers import greet

counter = 1
print(greet("A"))
print("SECRET =", SECRET)
print("sees counter_b from B?", "counter_b" in globals())
```

```{.python filename="utils/helpers.py" readonly="true"}
def greet(name):
    return f"Hello from helpers A, {name}"
```

```{.python filename="utils/err.py"}
from utils.helpers import greet

def boom():
    raise ValueError("boom from err.py")

boom()
```

```{.python filename="utils/rel.py"}
# A relative import: fails as "python utils/rel.py", works as "python -m utils.rel".
from . import helpers

print("name:", __name__, "| package:", __package__)
print(helpers.greet("module"))
```

```{.python filename="utils/__init__.py"}
```

```{.python .setup}
SECRET = "set by hidden setup"
print("THIS SETUP OUTPUT MUST NOT APPEAR")
```

:::

## Python B — same module names, must not see A

::: {.codespace #py-b}

```{.python filename="main.py"}
from utils.helpers import greet

print(greet("B"))
try:
    counter
    print("BLEED: saw counter from A")
except NameError:
    print("isolated: counter not defined")
try:
    SECRET
    print("BLEED: saw SECRET from A's setup")
except NameError:
    print("isolated: SECRET not defined")
counter_b = 2
```

```{.python filename="utils/helpers.py"}
def greet(name):
    return f"Hello from helpers B, {name}"
```

:::

## R A — box imports, hidden setup, leaks to clean up

::: {.codespace #r-a height="30rem"}

```{.r filename="main.R"}
box::use(./utils/helpers[greet])

print(greet("A"))
counter <- 1
leaked_global <<- "from A"
library(tools)
cat("SECRET =", SECRET, "\n")
```

```{.r filename="utils/helpers.R" readonly="true"}
box::use(./format[shout])

#' @export
greet <- function(name) shout(paste("Hello from helpers A,", name))

#' @export
fail <- function() stop("bad input from helpers")
```

```{.r filename="utils/format.R"}
#' @export
shout <- function(x) toupper(x)
```

```{.r filename="error.R"}
box::use(./utils/helpers[fail])
f <- function() fail()
f()
```

```{.r filename="plot.R"}
plot(1:10, main = "test plot")
warning("a warning from plot.R")
message("a message from plot.R")
```

```{.r .setup}
SECRET <- "set by hidden setup"
print("THIS SETUP OUTPUT MUST NOT APPEAR")
```

:::

## R B — must not see A

::: {.codespace #r-b}

```{.r filename="main.R"}
box::use(./utils/helpers[greet])
print(greet("B"))
cat("counter:", exists("counter"),
    "leaked_global:", exists("leaked_global"),
    "tools attached:", "package:tools" %in% search(),
    "SECRET:", exists("SECRET"), "\n")
```

```{.r filename="utils/helpers.R"}
#' @export
greet <- function(name) paste("Hello from helpers B,", name)
```

:::

## R persistent session from a src directory

::: {.codespace #r-persist src="codespaces/r-persist/"}
:::

## Python from a src directory (package, persistent)

::: {.codespace #py-src src="codespaces/py-src/" session="persistent"}
:::

## Read-only, display only

::: {.codespace #ro readonly="true" runnable="false" tree="show"}

```{.json filename="data/example.json"}
{"status": "ok", "message-type": "work"}
```

```{.python filename="main.py"}
print("can't run me")
```

:::

## Editor only

Just the editor: no explorer, tab bar or console. Only `main.py` shows.

::: {.codespace #ed-only editor-only="true"}

```{.python filename="helpers.py"}
def twice(x):
    return 2 * x
```

```{.python filename="main.py" open="true"}
from helpers import twice
print(twice(21))
```

:::

## Hidden setup: R and Python

Both codespaces define `SECRET` only in a hidden `.setup` block; no file
defines it. Run `main.R` and `main.py`. Each should print:

```
setup ran: TRUE                                  (Python: True)
Hello, reader | secret: from hidden setup        (Python: Hi reader ...)
helpers sees SECRET: FALSE                       (Python: False)
```

and **nothing** from the setup block itself. The third line is intentional:
imported modules (box modules in R, imported files in Python) can't see the
running file's variables, setup variables included, just as with
`Rscript main.R` / `python main.py`. So `main` passes `SECRET` to `greet()`.

::: {.codespace #demo-r}

```{.r filename="main.R"}
box::use(./utils/helpers[greet, sees_secret])

# SECRET isn't defined in any file: it comes from the hidden setup block.
cat("setup ran:", exists("SECRET"), "\n")
cat(greet("reader", SECRET), "\n")
# Modules don't see the caller's variables (box isolation), so pass them in.
cat("helpers sees SECRET:", sees_secret(), "\n")
x <- 42
```

```{.r filename="utils/helpers.R" readonly="true"}
#' @export
greet <- function(name, secret) paste("Hello,", name, "| secret:", secret)

#' @export
sees_secret <- function() exists("SECRET")
```

```{.r .setup}
SECRET <- "from hidden setup"
cat("THIS SETUP OUTPUT MUST NOT APPEAR\n")
```

:::

::: {.codespace #demo-py}

```{.python filename="main.py"}
from helpers import greet, sees_secret

# SECRET isn't defined in any file: it comes from the hidden setup block.
print("setup ran:", "SECRET" in globals())
print(greet("reader", SECRET))
# Imported modules only see their own globals, so pass SECRET in.
print("helpers sees SECRET:", sees_secret())
print("sees R's x?", "x" in globals())
```

```{.python filename="helpers.py"}
def greet(name, secret):
    return f"Hi {name} from Python | secret: {secret}"

def sees_secret():
    return "SECRET" in globals()
```

```{.python .setup}
SECRET = "from hidden setup"
print("THIS SETUP OUTPUT MUST NOT APPEAR")
```

:::
