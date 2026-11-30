:::: {.qcs-columns #columns-sticky editor="left" sticky="true"}

::: {.codespace #columns-sticky-ws notes="inline"}

```{.python filename="main.py"}
total = 0                                # <1>
for i in range(5):
    total += i                           # <2>
print(total)
```

1. start at zero
2. add each number

:::

#### Adding up numbers

This column is ordinary page content. Scroll down: the editor on the left
stays in view while this text moves past it.

A loop like the one on the left is the simplest way to add up numbers:
start a running total at zero, then add each number to it.

`range(5)` gives the numbers 0, 1, 2, 3 and 4, so the total is 10. Change
the 5 and press **Run** to check other totals.

Python also has a built-in for this, `sum(range(5))`, which does the same
in one line. Try replacing the loop with it.

The editor keeps your changes when you scroll away and come back, and even
after a reload.

::::
