::: {.codespace #notes-tour}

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
