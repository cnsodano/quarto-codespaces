::: {.codespace}

```{.python filename="main.py"}
from helpers import greet

for name in ["Ada", "Grace"]:
    print(greet(name))
```

```{.python filename="helpers.py"}
def greet(name):
    return f"Hello, {name}!"
```

:::
