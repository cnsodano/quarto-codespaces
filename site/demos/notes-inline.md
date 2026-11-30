::: {.codespace #notes-inline notes="inline" height="16rem"}

```{.python filename="main.py"}
import json                                   # <1>

data = json.loads('{"title": "An example"}')  # <2>
print(data["title"])                          # <3>
```

1. the standard library's JSON parser
2. text in, Python dict out
3. look up one key

:::
