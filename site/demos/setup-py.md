::: {.codespace #setup-py height="24rem"}

```{.python filename="main.py"}
from helpers import greet, sees_secret

# SECRET isn't defined in any file: it comes from the hidden setup block.
print("setup ran:", "SECRET" in globals())
print(greet("reader", SECRET))
# Imported modules only see their own globals, so pass SECRET in.
print("helpers sees SECRET:", sees_secret())
```

```{.python filename="helpers.py"}
def greet(name, secret):
    return f"Hi {name} | secret: {secret}"

def sees_secret():
    return "SECRET" in globals()
```

```{.python .setup}
SECRET = "from hidden setup"
print("this line never shows")
```

:::
