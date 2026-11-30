::: {.codespace #run-modes height="22rem"}

```{.python filename="pkg/rel.py" open="true"}
# A relative import: fails as "python pkg/rel.py",
# works as "python -m pkg.rel" (pick it from the ▾ next to Run).
from . import tools

print("name:", __name__, "| package:", __package__)
print(tools.double(21))
```

```{.python filename="pkg/tools.py"}
def double(x):
    return 2 * x
```

```{.python filename="pkg/__init__.py"}
```

:::
