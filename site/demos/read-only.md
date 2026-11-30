::: {.codespace #read-only readonly="true" runnable="false" tree="show" height="14rem"}

```{.json filename="data/response.json"}
{"status": "ok", "message-type": "work", "message": {"title": ["An example"]}}
```

```{.python filename="main.py"}
import json

work = json.load(open("data/response.json"))["message"]
print(work["title"][0])
```

:::
