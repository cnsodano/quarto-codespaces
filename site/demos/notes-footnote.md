::: {.codespace #notes-footnote notes="footnote" height="18rem"}

```{.python filename="config.py"}
BASE = "https://example.org/api"         # <1>
TIMEOUT = 30                             # <2>
RETRIES = 3                              # <3>
```

1. []{.pinned} Every request starts with this address. Change it to point the code at a test server.
2. []{.pinned} Seconds to wait for an answer before giving up.
3. []{.pinned} How many times to try again after a failed request.

:::
