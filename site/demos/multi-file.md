::: {.codespace #multi-file height="22rem"}

```{.python filename="main.py" open="true"}
from utils.helpers import greet

for name in ["Ada", "Grace"]:
    print(greet(name))
```

```{.python filename="utils/helpers.py" readonly="true"}
def greet(name):
    return f"Hello, {name}!"
```

```{.python filename="utils/__init__.py"}
```

:::
