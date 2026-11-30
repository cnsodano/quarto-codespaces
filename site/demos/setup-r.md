::: {.codespace #setup-r height="24rem"}

```{.r filename="main.R"}
box::use(./utils/helpers[greet, sees_secret])

# SECRET isn't defined in any file: it comes from the hidden setup block.
cat("setup ran:", exists("SECRET"), "\n")
cat(greet("reader", SECRET), "\n")
# Modules don't see the caller's variables (box isolation), so pass them in.
cat("helpers sees SECRET:", sees_secret(), "\n")
```

```{.r filename="utils/helpers.R" readonly="true"}
#' @export
greet <- function(name, secret) paste("Hello,", name, "| secret:", secret)

#' @export
sees_secret <- function() exists("SECRET")
```

```{.r .setup}
SECRET <- "from hidden setup"
cat("this line never shows\n")
```

:::
