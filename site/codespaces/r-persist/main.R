if (!exists("n")) n <- 0
n <- n + 1
cat("run", n, "\n")
x <- jsonlite::read_json("inputs/example.json")
cat("status:", x$status, "| greeting:", GREETING, "\n")
