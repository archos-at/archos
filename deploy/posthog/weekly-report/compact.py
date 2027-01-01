import json
import re
import sys

path, *at = sys.argv[1:]
text = open(path, encoding="utf-8").read()
text = "\n".join(line for line in text.split("\n") if not line.lstrip().startswith("--"))
if at:
    text = text.replace("now()", f"toDateTime('{at[0]}', 'UTC')")
print(json.dumps(re.sub(r"\s+", " ", text).strip(), ensure_ascii=False))
