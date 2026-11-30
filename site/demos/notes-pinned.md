::: {.codespace #notes-pinned readonly="true" runnable="false" height="16rem"}

```{.python filename="config.py"}
BASE = "https://example.org/api"         # <1>
TIMEOUT = 30                             # <2>
RETRIES = 3                              # <3>
```

1. []{.pinned} Where every request goes.
2. []{.pinned} Seconds to wait.
3. []{.pinned .inline} how many times to retry

:::
