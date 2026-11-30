::: {.codespace #r-box height="30rem"}

```{.r filename="main.R" open="true"}
box::use(./utils/helpers[greet])

print(greet("reader"))
```

```{.r filename="utils/helpers.R" readonly="true"}
box::use(./format[shout])

#' @export
greet <- function(name) shout(paste("Hello,", name))

#' @export
fail <- function() stop("bad input from helpers")
```

```{.r filename="utils/format.R"}
#' @export
shout <- function(x) toupper(x)
```

```{.r filename="plot.R"}
plot(1:10, main = "A plot in the console")
warning("a warning from plot.R")
message("a message from plot.R")
```

```{.r filename="error.R"}
box::use(./utils/helpers[fail])
f <- function() fail()
f()
```

:::
