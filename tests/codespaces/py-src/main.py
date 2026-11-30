from pkg.tools import double

n = globals().get("n", 0) + 1
print("run", n, "double:", double(n))
print(open("hidden_data.txt").read().strip())
