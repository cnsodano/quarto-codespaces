<!-- The before/after comparison at the top of the home page (index.qmd
includes it). Site-only: compare.css and the script at the end turn it
into a two-slide carousel, Python then R. Each slide stacks a
tutorial written with plain code blocks (a box that scrolls on its own) above the
same lesson as a codespace walkthrough. -->

::::::: {.qcs-compare .column-page}

::::::::: {.compare-window}

:::::::: {.compare-track}

:::::: {.compare-slide data-lang="Python"}

::::: {.compare-old}
# Without Quarto Codespaces: a tutorial with code blocks {.compare-heading}

The same lesson written the usual way: text, then a file, then more text. Scroll this box to read it all.

:::: {.compare-scroll tabindex="0" aria-label="The Python example as a tutorial with plain code blocks"}

In this lesson we'll build a tiny grade report: read a list of exam scores from a CSV file,
print the class average, and list everyone who passed. It's small, but it's split into files
the way a real project would be. Here's how the folder is laid out:

```{.default}
grades/
├── main.py
├── config.py
├── analysis/
│   ├── __init__.py
│   ├── load.py
│   └── summary.py
└── data/
    └── scores.csv
```

`analysis/__init__.py` is an empty file. It's there so Python treats the **analysis** folder
as a package, which is what lets `main.py` import from it.

**The main script.** Everything starts in `main.py`. Read it once from top to bottom; we'll
go through the pieces it uses in a moment.

```{.python filename="main.py"}
from analysis.load import read_scores
from analysis.summary import average
from config import PASS_MARK

scores = read_scores("data/scores.csv")
print("average:", round(average(scores.values()), 1))

passed = [name for name, s in scores.items() if s >= PASS_MARK]
print("passed:", ", ".join(passed))
```

The first three lines are the imports. `main.py` takes two functions from the **analysis**
package and one setting from `config.py`, like any Python project. Then it reads the scores in
`data/scores.csv` into a dict that maps each name to a score, and prints the average.

**Reading the data.** `read_scores` lives in `analysis/load.py`. It uses Python's built-in
`csv` module, and each row of the file becomes one entry in the dict:

```{.python filename="analysis/load.py"}
import csv

def read_scores(path):
    with open(path, newline="") as f:
        return {row["name"]: int(row["score"]) for row in csv.DictReader(f)}
```

This is the file it reads:

```{.csv filename="data/scores.csv"}
name,score
Ada,91
Grace,78
Alan,42
```

**The average.** `analysis/summary.py` has one function, the mean of any list of numbers:

```{.python filename="analysis/summary.py"}
def average(values):
    values = list(values)
    return sum(values) / len(values)
```

**The pass mark.** It's kept in `config.py`, so there's one place to change it:

```{.python filename="config.py"}
PASS_MARK = 50
```

**Who passed.** Back in `main.py` (scroll up if you need to see it again), the last two lines
keep the names of everyone at or above the pass mark:

```python
passed = [name for name, s in scores.items() if s >= PASS_MARK]
print("passed:", ", ".join(passed))
```

**Running it.** To try this yourself, create the folders and files above on your computer,
copying each block into the right file (don't forget the empty `__init__.py`). Then open a
terminal in the `grades` folder and run:

```{.bash}
python main.py
```

You should see:

```{.default}
average: 70.3
passed: Ada, Grace
```

Now change `PASS_MARK` in `config.py` and run it again to see the list change.

::::
:::::

::::: {.compare-new}
# With Quarto Codespaces: a guided tour of the project {.compare-heading}

The same lesson as a walkthrough of the files themselves. Press **Start walkthrough**.

In this lesson we'll build a tiny grade report: read a list of exam scores from a CSV file,
print the class average, and list everyone who passed. The whole project is below. The
walkthrough goes through it one file at a time, in the order the code runs, and ends by
running it.

:::: {.codespace #compare-py height="32rem" open="main.py"}

```{.python filename="main.py"}
from analysis.load import read_scores                            # <4>
from analysis.summary import average                             # <4>
from config import PASS_MARK                                     # <4>

scores = read_scores("data/scores.csv")                          # <5>
print("average:", round(average(scores.values()), 1))            # <5>

passed = [name for name, s in scores.items() if s >= PASS_MARK]  # <10>
print("passed:", ", ".join(passed))                              # <10>
```

```{.python filename="config.py"}
PASS_MARK = 50                              # <9>
```

```{.python filename="analysis/__init__.py"}
```

```{.python filename="analysis/load.py"}
import csv                                                                    # <6>

def read_scores(path):                                                        # <6>
    with open(path, newline="") as f:                                         # <6>
        return {row["name"]: int(row["score"]) for row in csv.DictReader(f)}  # <6>
```

```{.python filename="analysis/summary.py"}
def average(values):                        # <8>
    values = list(values)                   # <8>
    return sum(values) / len(values)        # <8>
```

```{.csv filename="data/scores.csv"}
name,score
Ada,91
Grace,78
Alan,42

```

1. []{.explorer title="The project"} This is the whole project. It's small, but it's split
   into files the way a real project would be:

   - **main.py** runs everything,
   - **config.py** holds one setting,
   - **analysis/** has the code that does the work,
   - **data/** has the scores.

   You can click any file to open it, now or later.
2. []{filenames="analysis/__init__.py" title="An empty file"} `analysis/__init__.py` is
   empty. It's there so Python treats the **analysis** folder as a package, which is what
   lets `main.py` import from it.
3. []{filenames="main.py" open="main.py" title="The main script"} Everything starts in
   `main.py`. Read it once from top to bottom; the next steps go through the pieces it uses.
4. []{title="The imports"} The first three lines are the imports. `main.py` takes two
   functions from the **analysis** package and one setting from `config.py`, like any Python
   project. Each import names a folder, a file in it, and a name in that file:

   ```
   from analysis.load import read_scores
        ^        ^           ^
        folder   load.py     the function in it
   ```
5. []{title="Read, then average"} Then it reads the scores in `data/scores.csv` into a dict
   that maps each name to a score, and prints the average rounded to one decimal place.
6. []{title="Reading the data"} `read_scores` lives in `analysis/load.py`. It uses Python's
   built-in `csv` module: `csv.DictReader` gives one dict per row, keyed by the column
   names, and each row becomes one entry in the result. For our file that's:

   ```
   {"Ada": 91, "Grace": 78, "Alan": 42}
   ```

   `int(...)` matters: everything read from a CSV is text, and you can't average text.
7. []{filenames="data/scores.csv" open="data/scores.csv" title="The data"} This is the
   file it reads. The first row holds the column names, `name` and `score`, which is why
   `read_scores` looks up `row["name"]` and `row["score"]`.
8. []{title="The average"} `analysis/summary.py` has one function, the mean of any list of
   numbers. `scores.values()` isn't a list (it's a *view* of the dict's values), so
   `list(values)` turns it into one before `len()` counts it.
9. []{title="The pass mark"} The pass mark is kept in `config.py`, so there's one place to
   change it.
10. []{title="Who passed"} Back in `main.py`, the last two lines keep the names of everyone
    at or above the pass mark. The list comprehension does the same as this loop:

    ```
    passed = []
    for name, s in scores.items():
        if s >= PASS_MARK:
            passed.append(name)
    ```
11. []{.run file="main.py" title="Run it"} Here's the output. The average is
    (91 + 78 + 42) / 3 = 70.3, and Alan's 42 is under the pass mark of 50.
12. []{filenames="config.py" open="config.py" title="Your turn"} Press **Finish** to
    unlock the code. Then change `PASS_MARK` to `80` and press **Run**: only Ada passes.

::::

There's nothing to install and no files to create: the whole project runs in the page.

:::::

::::::

:::::: {.compare-slide data-lang="R"}

::::: {.compare-old}
##### Before: a tutorial with code blocks {.compare-heading}

The same lesson written the usual way: text, then a file, then more text. Scroll this box to read it all.

:::: {.compare-scroll tabindex="0" aria-label="The R example as a tutorial with plain code blocks"}

In this lesson we'll build a tiny grade report: read a list of exam scores from a CSV file,
print the class average, and list everyone who passed. It's small, but it's split into files
the way a real project would be. Here's how the folder is laid out:

```{.default}
grades/
├── main.R
├── config.R
├── analysis/
│   ├── load.R
│   └── summary.R
└── data/
    └── scores.csv
```

The files import each other with the [box](https://klmr.me/box/) package, so install it
first if you don't have it: `install.packages("box")`.

**The main script.** Everything starts in `main.R`. Read it once from top to bottom; we'll
go through the pieces it uses in a moment.

```{.r filename="main.R"}
box::use(./analysis/load[read_scores], ./analysis/summary[average])
box::use(./config[PASS_MARK])

scores <- read_scores("data/scores.csv")
cat("average:", round(average(scores$score), 1), "\n")

passed <- scores$name[scores$score >= PASS_MARK]
cat("passed:", paste(passed, collapse = ", "), "\n")
```

The two `box::use()` lines are the imports. `main.R` takes two functions from the files in
the **analysis** folder and one setting from `config.R`, like a real R project. Then it reads
the scores in `data/scores.csv` into a data frame and prints the average.

**Reading the data.** `read_scores` lives in `analysis/load.R`. It uses base R's
`read.csv()`, and each row of the file is one person. The `#' @export` line tells box which
names other files may import:

```{.r filename="analysis/load.R"}
#' @export
read_scores <- function(path) {
  utils::read.csv(path)
}
```

This is the file it reads:

```{.csv filename="data/scores.csv"}
name,score
Ada,91
Grace,78
Alan,42
```

**The average.** `analysis/summary.R` has one function, the mean of any vector of numbers:

```{.r filename="analysis/summary.R"}
#' @export
average <- function(x) sum(x) / length(x)
```

**The pass mark.** It's kept in `config.R`, so there's one place to change it:

```{.r filename="config.R"}
#' @export
PASS_MARK <- 50
```

**Who passed.** Back in `main.R` (scroll up if you need to see it again), the last two lines
keep the names of everyone at or above the pass mark:

```r
passed <- scores$name[scores$score >= PASS_MARK]
cat("passed:", paste(passed, collapse = ", "), "\n")
```

**Running it.** To try this yourself, create the folders and files above on your computer,
copying each block into the right file. Then open a terminal in the `grades` folder and run:

```{.bash}
Rscript main.R
```

You should see:

```{.default}
average: 70.3
passed: Ada, Grace
```

Now change `PASS_MARK` in `config.R` and run it again to see the list change.

::::
:::::

::::: {.compare-new}
##### With quarto-codespaces: a guided tour of the project {.compare-heading}

The same lesson as a walkthrough of the files themselves. Press **Start walkthrough**.

In this lesson we'll build a tiny grade report: read a list of exam scores from a CSV file,
print the class average, and list everyone who passed. The whole project is below. The
walkthrough goes through it one file at a time, in the order the code runs, and ends by
running it.

:::: {.codespace #compare-r height="32rem" open="main.R"}

```{.r filename="main.R"}
box::use(./analysis/load[read_scores], ./analysis/summary[average])  # <3>
box::use(./config[PASS_MARK])                                        # <3>

scores <- read_scores("data/scores.csv")                             # <4>
cat("average:", round(average(scores$score), 1), "\n")               # <4>

passed <- scores$name[scores$score >= PASS_MARK]                     # <9>
cat("passed:", paste(passed, collapse = ", "), "\n")                 # <9>
```

```{.r filename="config.R"}
#' @export
PASS_MARK <- 50                             # <8>
```

```{.r filename="analysis/load.R"}
#' @export                                  # <5>
read_scores <- function(path) {             # <5>
  utils::read.csv(path)                     # <5>
}                                           # <5>
```

```{.r filename="analysis/summary.R"}
#' @export
average <- function(x) sum(x) / length(x)   # <7>
```

```{.csv filename="data/scores.csv"}
name,score
Ada,91
Grace,78
Alan,42

```

1. []{.explorer title="The project"} This is the whole project. It's small, but it's split
   into files the way a real project would be:

   - **main.R** runs everything,
   - **config.R** holds one setting,
   - **analysis/** has the code that does the work,
   - **data/** has the scores.

   The files import each other with the [box](https://klmr.me/box/) package, which is
   already installed here. You can click any file to open it, now or later.
2. []{filenames="main.R" open="main.R" title="The main script"} Everything starts in
   `main.R`. Read it once from top to bottom; the next steps go through the pieces it uses.
3. []{title="The imports"} The two `box::use()` lines are the imports. `main.R` takes two
   functions from the files in the **analysis** folder and one setting from `config.R`,
   like a real R project. Each import is a path to a file (without `.R`), then the names
   to take from it in brackets:

   ```
   box::use(./analysis/load[read_scores])
            ^               ^
            the file        the function in it
            analysis/load.R
   ```
4. []{title="Read, then average"} Then it reads the scores in `data/scores.csv` into a data
   frame and prints the average of the `score` column, rounded to one decimal place.
5. []{title="Reading the data"} `read_scores` lives in `analysis/load.R`. It uses base R's
   `read.csv()`, and each row of the file is one person:

   ```
      name score
   1   Ada    91
   2 Grace    78
   3  Alan    42
   ```

   The `#' @export` line tells box which names other files may import.
6. []{filenames="data/scores.csv" open="data/scores.csv" title="The data"} This is the
   file it reads. The first row holds the column names, which become the data frame's
   columns: `scores$name` and `scores$score`.
7. []{title="The average"} `analysis/summary.R` has one function, the mean of any vector of
   numbers. It's the same as R's own `mean()`, written out so you can see what it does.
8. []{title="The pass mark"} The pass mark is kept in `config.R`, so there's one place to
   change it.
9. []{title="Who passed"} Back in `main.R`, the last two lines keep the names of everyone
   at or above the pass mark. The comparison gives one `TRUE` or `FALSE` per person, and
   the brackets keep the names where it's `TRUE`:

   ```
   scores$score >= PASS_MARK   # TRUE  TRUE  FALSE
   scores$name[...]            # "Ada" "Grace"
   ```
10. []{.run file="main.R" title="Run it"} Here's the output. The average is
    (91 + 78 + 42) / 3 = 70.3, and Alan's 42 is under the pass mark of 50.
11. []{filenames="config.R" open="config.R" title="Your turn"} Press **Finish** to
    unlock the code. Then change `PASS_MARK` to `80` and press **Run**: only Ada passes.

::::

There's nothing to install and no files to create: the whole project runs in the page.

:::::

::::::

::::::::

:::::::::

```{=html}
<button type="button" class="compare-switch compare-to-r" aria-label="Show the same example in R" title="Show the same example in R"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640"><path fill="#a4d1f0" d="M610.5 290.6C610.5 183.1 480.4 96 320 96C159.6 96 29.5 183.1 29.5 290.6C29.5 386.4 132.8 466 268.9 482.1L268.9 544L368 544L368 482.5C392.3 479.8 415.6 475.1 437.4 468.6L477.5 544L589.5 544L522.1 430.3C576.6 394.9 610.5 345.4 610.5 290.6zM143.7 305.1C143.7 231.6 242.6 172.1 364.5 172.1C486.4 172.1 576.4 212.8 576.4 305.1C576.4 355.2 549.9 390.1 506.1 411.5C503.7 409.9 501.4 408.6 499.7 407.8C489.5 402.6 471.9 397.3 471.9 397.3C471.9 397.3 558.5 390.9 558.5 304.6C558.5 218.3 467.9 216.7 467.9 216.7L268.9 216.7L268.9 425C194.8 403.5 143.7 357.9 143.7 305.1zM368.8 343.4L368.8 287.8C426.6 287.8 456.6 281 456.6 315.1C456.6 351.6 418.4 343.4 368.8 343.4zM367.9 415.9L394.5 415.9C405.3 415.9 413.4 427.6 418.5 435.1C402.4 437 385.5 437.9 367.9 438L367.9 415.9z"/></svg><span>See it in R</span></button>
<button type="button" class="compare-switch compare-to-py" aria-label="Back to the Python example" title="Back to the Python example"><svg aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640"><path fill="rgb(152, 195, 121)" d="M535.8 264.5C528.1 233.6 513.5 210.3 482.4 210.3L442.3 210.3L442.3 257.7C442.3 294.5 411.1 325.5 375.5 325.5L268.7 325.5C239.5 325.5 215.3 350.5 215.3 379.8L215.3 481.6C215.3 510.6 240.5 527.6 268.7 535.9C302.5 545.8 335 547.6 375.5 535.9C402.4 528.1 428.9 512.4 428.9 481.6L428.9 440.9L322.2 440.9L322.2 427.3L482.4 427.3C513.5 427.3 525 405.6 535.8 373.1C547 339.6 546.5 307.4 535.8 264.5zM382.2 508.7C374.6 509.2 367.3 505.5 363.3 499C359.4 492.4 359.4 484.3 363.3 477.7C367.3 471.2 374.6 467.5 382.2 468C389.8 467.5 397.1 471.2 401.1 477.7C405 484.3 405 492.4 401.1 499C397.1 505.5 389.8 509.2 382.2 508.7zM263.8 312.1L370.6 312.1C400.3 312.1 424 287.6 424 257.8L424 155.9C424 126.9 399.6 105.2 370.6 100.3C334.8 94.4 295.9 94.7 263.8 100.4C218.6 108.4 210.4 125.1 210.4 156L210.4 196.7L317.3 196.7L317.3 210.3L170.3 210.3C139.2 210.3 112 229 103.5 264.5C93.7 305.2 93.3 330.6 103.5 373.1C111.1 404.7 129.2 427.3 160.3 427.3L197 427.3L197 378.5C197 343.2 227.5 312.1 263.8 312.1zM257.2 128.7C268.5 128.7 277.6 137.8 277.6 149.1C277.6 160.4 268.5 169.5 257.2 169.5C245.9 169.5 236.8 160.4 236.8 149.1C236.8 137.8 245.9 128.7 257.2 128.7z"/></svg><span>Back to Python</span></button>
<script>
// Two-slide carousel: the buttons slide the track; the slide that's off
// screen is `inert` (not focusable or clickable) but still laid out, so its
// codespace keeps its size.
document.querySelectorAll(".qcs-compare").forEach((box) => {
  const slides = box.querySelectorAll(".compare-slide");
  const show = (i) => {
    box.dataset.slide = String(i);
    slides.forEach((s, k) => (s.inert = k !== i));
  };
  box.querySelector(".compare-to-r").addEventListener("click", () => show(1));
  box.querySelector(".compare-to-py").addEventListener("click", () => show(0));
  show(0);
});
</script>
```

:::::::
