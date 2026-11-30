::::{.codespace tree="show" console="collapsed"}

````{.markdown filename='codespace.qmd'}

::: {.codespace}   # <1>

```{.python filename="main.py"}  # <2> 
from helpers import greet # <2> # <3>
# <2> # <3>
for name in ["Ada", "Grace"]: # <2> # <3>
    print(greet(name)) # <2> # <3>
``` # <2>

```{.python filename="helpers.py"} # <4>
def greet(name): # <4>
    return f"Hello, {name}!" # <4>
``` # <4>

::: # <5> 

````

1. []{title="Defining a codespace"} Use simple quarto syntax to create codespace components
2. []{} Turn standard static code blocks into full-fledged, editable files by adding a filename
3. []{} Write Python or R code and the output will have syntax highlighting to distinguish functions, variables, and operators
4. []{} Every new code block within the `:::{.codespace}` will become a new file in your codespace's virtual directory. Create subfolders by passing relative paths, e.g. `utils/helpers.py`
5. []{} Don't forget to close off your codespace block!
6. []{.explorer title="The file explorer pane"} Files you specify in markdown will appear here; users can click on them to read the file. 
7. []{filenames="main.py"} Let's look at `main.py`.

```{.python filename="main.py"}
from helpers import greet # <8> # <10>
# <8>  
for name in ["Ada", "Grace"]: # <8> # <12>
    print(greet(name)) # <8>
```   
 
```{.python filename="helpers.py"}
def greet(name): # <11>
    return f"Hello, {name}!" # <11>
```

8. []{title="main.py"} This is what the output for the first python file we specified would look like!
9. []{.run file="main.py"} The code is fully executable, too!
10. []{} Imports across files work as they would in any IDE
11. []{title="helpers.py"} `greet` is defined in `helpers.py` but imported to `main.py` 
12. []{title="main.py"} Try changing the name and running the code to see the output yourself:

::::