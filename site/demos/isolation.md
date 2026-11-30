::: {.codespace #iso-a height="16rem"}

```{.python filename="main.py"}
from helpers import who

counter = 1
print(who())
```

```{.python filename="helpers.py"}
def who():
    return "helpers.py from codespace A"
```

:::

::: {.codespace #iso-b height="16rem"}

```{.python filename="main.py"}
from helpers import who

print(who())
print("sees counter from A?", "counter" in globals())
```

```{.python filename="helpers.py"}
def who():
    return "helpers.py from codespace B"
```

:::
