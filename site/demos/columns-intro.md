:::: {.qcs-columns #columns-intro editor="right"}

::: {.qcs-editor-column}
#### Try it yourself

Edit the list and press **Run**. This text scrolls away; the codespace stays.

::: {.codespace #columns-intro-ws}

```{.python filename="main.py"}
names = ["Ada", "Grace"]
print(len(names), "names")
```

:::
:::

#### Counting a list

`len()` counts the items in a list. Add a name to the list on the right and
run it again: the count goes up by one.

The heading and sentence above the editor belong to the editor's column,
because they're inside the `.qcs-editor-column` div with the codespace.

Everything else in the layout, like this text, goes in the other column.

::::
