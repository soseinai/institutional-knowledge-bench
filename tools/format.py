"""Put the JSON files of the companies in one fixed format.

    python3 -B tools/format.py <directory or file> [...]          rewrite the files that are not in the format
    python3 -B tools/format.py --check <directory or file> [...]  report only; exit code 1 if a file is not

.json   indented by two spaces, one key per line, keys in the order they have, text as UTF-8
.jsonl  one record per line as compact JSON, no empty lines, a newline at the end of the file

Only the layout changes. The data of a file is the same before and after.
"""

import json, sys
from pathlib import Path


def canonical(text, suffix):
    """The text of a .json or .jsonl file in the fixed format."""
    if suffix == ".jsonl":
        return "".join(json.dumps(json.loads(line), ensure_ascii=False) + "\n"
                       for line in text.splitlines() if line.strip())
    return json.dumps(json.loads(text), indent=2, ensure_ascii=False) + "\n"


def files(paths):
    for p in map(Path, paths):
        found = sorted(q for q in p.rglob("*") if q.suffix in (".json", ".jsonl")) if p.is_dir() else [p]
        yield from (q for q in found if ".git" not in q.parts)


def main(argv):
    check = "--check" in argv
    todo = [p for p in files(a for a in argv if a != "--check") if p.read_text() != canonical(p.read_text(), p.suffix)]
    for p in todo:
        if not check:
            p.write_text(canonical(p.read_text(), p.suffix))
        print(("not in the format: " if check else "formatted: ") + str(p))
    print(f"{len(todo)} file(s) " + ("not in the format" if check else "formatted"))
    return int(check and bool(todo))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
