"""Add the finished author files of a company to its main files.

    python3 -B tools/merge_parts.py companies/<id> [...]

Author files (EXTEND_BRIEF.md) and the check that must pass before one is merged:
    stories.part-K.jsonl + tasks.part-K.jsonl   new stories and their tasks   check.py --part K
    tasks.more-K.jsonl                           more tasks for the stories of block K
                                                 (stories 10K-9 .. 10K)        check.py --more K
    tasks.nulls.jsonl                            more null tasks               check.py --nulls
New stories go to stories.jsonl. New tasks go to tasks.jsonl: they are not assigned to a part
yet, and `split.py` assigns them. This tool never changes the part files train/, validation/,
test/. In a company whose option order is random already (`order.py`), the new tasks get a
random option order here, in tasks.jsonl and in their author file. It works for a company that is assigned and for one that is not.

A file that is merged already is skipped, so the command can run again after more files are
finished. It prints what it merged and what waits.
"""

import json, re, sys
from pathlib import Path

import check, order


def jsonl(rows):
    return "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)


def merged_state(rows, have):
    """"merged" when every task of rows is in the company, identical; "new" when none is;
    otherwise a problem text."""
    known = [t for t in rows if t["id"] in have]
    if not known:
        return "new"
    if len(known) == len(rows) and all(have[t["id"]] == t for t in rows):
        return "merged"
    differ = [t["id"] for t in known if have[t["id"]] != t]
    if differ:
        return f"{len(differ)} tasks differ from the merged tasks with the same id ({', '.join(differ[:5])})"
    return f"{len(known)} of {len(rows)} tasks are merged already"


def add_tasks(folder, new):
    """Append tasks to tasks.jsonl (the tasks that are not assigned yet), in the fixed order.
    In a company whose option order is random already (order.py), the new tasks get theirs now."""
    loose_file = folder / "tasks.jsonl"
    loose = check.read(loose_file) if loose_file.exists() else []
    loose = sorted(loose + new, key=lambda t: check.task_order(t["id"]))
    loose_file.write_text(jsonl(loose))
    if new and order.done(folder):
        order.shuffle(folder, only={t["id"] for t in new})


def merge_story_parts(folder, merged, waiting):
    if not (folder / "plan.jsonl").exists():
        return
    plan = check.read(folder / "plan.jsonl")
    stories = check.read(folder / "stories.jsonl")
    have = {s["id"] for s in stories}
    known = {t["id"] for t in check.read_tasks(folder)}
    new_tasks = []
    for part in sorted({p["part"] for p in plan}):
        source = folder / f"stories.part-{part}.jsonl"
        if source.exists() and {s["id"] for s in check.read(source)} <= have:
            continue  # merged already
        problems = check.check(folder, part)
        if problems:
            waiting.append((f"part {part}", f"{len(problems)} problems" if source.exists() else "not written"))
            continue
        new = [s for s in check.read(source) if s["id"] not in have]
        ids = {s["id"] for s in new}
        stories += new
        new_tasks += [t for t in check.read(folder / f"tasks.part-{part}.jsonl") if t["story"] in ids and t["id"] not in known]
        have |= ids
        merged.append(f"part {part}")
    if not new_tasks and not any(m.startswith("part ") for m in merged):
        return
    stories.sort(key=lambda s: int(s["id"][1:]))
    company = json.loads((folder / "company.json").read_text())
    # A plan can hold more stories than are merged now: never lower its target.
    company["stories_target"] = max(company.get("stories_target", 20), len(stories))
    (folder / "company.json").write_text(json.dumps(company, indent=2, ensure_ascii=False) + "\n")
    (folder / "stories.jsonl").write_text(jsonl(stories))
    add_tasks(folder, new_tasks)


def merge_tasks(folder, name, merged, waiting, **which):
    """One tasks.more-K.jsonl or tasks.nulls.jsonl file."""
    rows = check.read(folder / name)
    have = {t["id"]: t for t in check.read_tasks(folder)}
    state = merged_state(rows, have)
    if state == "merged":
        return
    if state != "new":
        waiting.append((name, state))
        return
    if which.get("more") is not None:
        k = which["more"]
        merged_ids = {s["id"] for s in check.read(folder / "stories.jsonl")}
        block = [f"s{n:02d}" for n in range((k - 1) * check.BLOCK + 1, k * check.BLOCK + 1)]
        if not set(block) <= merged_ids:
            waiting.append((name, f"the stories {block[0]}..{block[-1]} are not all in stories.jsonl yet"))
            return
    problems = check.check(folder, **which)
    if problems:
        waiting.append((name, f"{len(problems)} problems"))
        return
    add_tasks(folder, rows)
    merged.append(name)


def main(folder):
    folder = Path(folder)
    merged, waiting = [], []
    merge_story_parts(folder, merged, waiting)
    more = sorted((int(m.group(1)), f.name) for f in folder.glob("tasks.more-*.jsonl")
                  if (m := re.fullmatch(r"tasks\.more-(\d+)\.jsonl", f.name)))
    for k, name in more:
        merge_tasks(folder, name, merged, waiting, more=k)
    if (folder / "tasks.nulls.jsonl").exists():
        merge_tasks(folder, "tasks.nulls.jsonl", merged, waiting, nulls=True)
    stories, tasks = check.read(folder / "stories.jsonl"), check.read_tasks(folder)
    loose = sum(p is None for p in check.task_parts(folder).values())
    print(f"{folder}: {len(stories)} stories, {len(tasks)} tasks ({loose} not assigned to a part); "
          f"merged {merged or 'nothing'}; waiting {waiting or 'nothing'}")
    problems = check.check(folder)
    print("check:", "OK" if not problems else problems[:10])
    if loose:
        print(f"next: python3 -B tools/split.py {folder}")
    return merged, waiting


if __name__ == "__main__":
    for f in sys.argv[1:]:
        main(f)
