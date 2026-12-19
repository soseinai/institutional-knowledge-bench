"""Add the finished parts of an extended company to its main files.

    python3 -B tools/merge_parts.py companies/<split>/<id>

A part K is merged only when `check.py --part K` passes. Stories already in stories.jsonl are
skipped, so the command can run again after more parts are finished. Null tasks stay at the end.
"""

import json, sys
from pathlib import Path

import check


def main(folder):
    folder = Path(folder)
    plan = check.read(folder / "plan.jsonl")
    stories, tasks = check.read(folder / "stories.jsonl"), check.read(folder / "tasks.jsonl")
    have = {s["id"] for s in stories}
    nulls = [t for t in tasks if t.get("story") is None]
    tasks = [t for t in tasks if t.get("story") is not None]
    merged, waiting = [], []
    for part in sorted({p["part"] for p in plan}):
        problems = check.check(folder, part)
        if problems:
            waiting.append((part, len(problems)))
            continue
        new = [s for s in check.read(folder / f"stories.part-{part}.jsonl") if s["id"] not in have]
        ids = {s["id"] for s in new}
        stories += new
        tasks += [t for t in check.read(folder / f"tasks.part-{part}.jsonl") if t["story"] in ids]
        have |= ids
        merged.append(part)
    stories.sort(key=lambda s: int(s["id"][1:]))
    order = {s["id"]: n for n, s in enumerate(stories)}
    tasks.sort(key=lambda t: (order[t["story"]], t["id"]))
    company = json.loads((folder / "company.json").read_text())
    company["stories_target"] = len(stories)
    (folder / "company.json").write_text(json.dumps(company, indent=1, ensure_ascii=False) + "\n")
    for name, rows in (("stories.jsonl", stories), ("tasks.jsonl", tasks + nulls)):
        (folder / name).write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
    print(f"{folder}: {len(stories)} stories, {len(tasks) + len(nulls)} tasks; parts merged {merged}; "
          f"parts not ready {waiting}")
    problems = check.check(folder)
    print("check:", "OK" if not problems else problems[:10])


if __name__ == "__main__":
    for f in sys.argv[1:]:
        main(f)
