#!/usr/bin/env python3
"""Set up the P3 GitHub repo: labels, milestones, backlog issues, merge settings
and branch protection on main.

Requirements: GitHub CLI (`gh`) installed and logged in (`gh auth login`), run
from inside a clone of the repo. Safe to re-run: existing labels are updated,
existing milestones and issues are skipped.

Usage:
    python scripts/github_bootstrap.py --dry-run     # show what would happen
    python scripts/github_bootstrap.py               # labels, milestones, issues, settings
    python scripts/github_bootstrap.py --protect     # also protect main (run after the first push)
"""
import argparse
import json
import pathlib
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
DRY = False

LABELS = {
    "story": ("0e8a16", "Backlog user story"),
    "bug": ("d73a4a", "Something is broken"),
    "sprint-1": ("1d76db", "Sprint 1 (D1-D5)"),
    "sprint-2": ("5319e7", "Sprint 2 (D6-D10)"),
    "backlog": ("cccccc", "Not scheduled"),
    "commit": ("0052cc", "Committed for the sprint"),
    "stretch": ("fbca04", "Stretch: cut first if the sprint slips"),
    "contract-change": ("b60205", "Changes an API or event contract; affected owners must review"),
    "owner:M1": ("c5def5", "Identity / platform"),
    "owner:M2": ("c5def5", "Course"),
    "owner:M3": ("c5def5", "Content"),
    "owner:M4": ("c5def5", "Enrolment-assessment"),
    "owner:M5": ("c5def5", "Review"),
    "owner:M6": ("c5def5", "Notification / observability"),
    "owner:all": ("c5def5", "Whole team"),
}
MILESTONES = {
    "Sprint 1": "Foundation and decomposition (D1-D5)",
    "Sprint 2": "Distributed behaviour and quality (D6-D10)",
}


def gh(*args, input_text=None, check=True, write=True):
    """Run a gh command and return stdout. Commands that change GitHub are skipped in --dry-run."""
    cmd = ["gh", *args]
    if DRY and write:
        print("  [dry-run]", " ".join(a if len(a) < 60 else a[:57] + "..." for a in cmd))
        return ""
    result = subprocess.run(cmd, input=input_text, capture_output=True, text=True, encoding="utf-8")
    if check and result.returncode != 0:
        sys.exit(f"gh failed: {' '.join(cmd[:4])}...\n{result.stderr.strip()}")
    return result.stdout


def area_label(epic):
    return "area:" + epic.split("/")[0].strip().lower().replace(" ", "-")


def issue_body(s):
    return (
        f"**Backlog ID:** {s['id']}  \n"
        f"**Epic:** {s['epic']}  \n"
        f"**Component:** {s['component']}  \n"
        f"**Planned:** {s['sprint']}, {s['day']} · {s['points']} pts · {s['priority']} · {s['commitment']}\n\n"
        f"### User story\n{s['story']}\n\n"
        f"### Acceptance criteria\n{s['acceptance']}\n\n"
        f"### Requirement refs\n{s['refs']}\n\n"
        f"### Dependencies\n{s['deps']}\n\n"
        f"### Test evidence\n{s['evidence']}\n"
    )


def main():
    global DRY
    p = argparse.ArgumentParser()
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--protect", action="store_true", help="protect the main branch")
    a = p.parse_args()
    DRY = a.dry_run

    repo = json.loads(gh("repo", "view", "--json", "nameWithOwner", write=False))["nameWithOwner"]
    print(f"Repository: {repo}")
    stories = json.loads((HERE / "backlog.json").read_text(encoding="utf-8"))

    print("Labels...")
    for epic in sorted({area_label(s["epic"]) for s in stories}):
        LABELS.setdefault(epic, ("ededed", "Area"))
    for name, (color, desc) in LABELS.items():
        gh("label", "create", name, "--color", color, "--description", desc, "--force")

    print("Milestones...")
    existing = {m["title"] for m in json.loads(gh("api", f"repos/{repo}/milestones?state=all&per_page=100", write=False) or "[]")}
    for title, desc in MILESTONES.items():
        if title not in existing:
            gh("api", "-X", "POST", f"repos/{repo}/milestones", "-f", f"title={title}", "-f", f"description={desc}")

    print("Issues...")
    titles = {i["title"] for i in json.loads(
        gh("issue", "list", "--state", "all", "--limit", "500", "--json", "title", write=False) or "[]")}
    created = 0
    for s in stories:
        title = f"{s['id']}: {s['epic']}"
        if title in titles:
            continue
        sprint = {"Sprint 1": "sprint-1", "Sprint 2": "sprint-2"}.get(s["sprint"], "backlog")
        labels = ["story", sprint, f"owner:{s['owner']}", area_label(s["epic"])]
        if s["commitment"] == "Stretch":
            labels.append("stretch")
        elif s["commitment"] == "Commit":
            labels.append("commit")
        args = ["issue", "create", "--title", title, "--body-file", "-", "--label", ",".join(labels)]
        if s["sprint"] in MILESTONES:
            args += ["--milestone", s["sprint"]]
        gh(*args, input_text=issue_body(s))
        created += 1
    print(f"  {created} issues created ({len(stories) - created} already existed)")

    print("Merge settings (squash only, delete branches after merge)...")
    gh("api", "-X", "PATCH", f"repos/{repo}",
       "-F", "allow_squash_merge=true", "-F", "allow_merge_commit=false",
       "-F", "allow_rebase_merge=false", "-F", "delete_branch_on_merge=true")

    if a.protect:
        print("Protecting main...")
        rules = {
            "required_status_checks": None,   # add the CI check name here once CI exists (P3-CI-001)
            "enforce_admins": False,
            "required_pull_request_reviews": {
                "required_approving_review_count": 1,
                "require_code_owner_reviews": True,
                "dismiss_stale_reviews": True,
            },
            "restrictions": None,
            "required_linear_history": True,
            "allow_force_pushes": False,
            "allow_deletions": False,
        }
        out = subprocess.run(["gh", "api", "-X", "PUT", f"repos/{repo}/branches/main/protection", "--input", "-"],
                             input=json.dumps(rules), capture_output=True, text=True, encoding="utf-8") \
            if not DRY else None
        if out and out.returncode != 0:
            print("  Could not protect main:", out.stderr.strip())
            print("  Private repos need a public repo, GitHub Team, or GitHub Pro/Education for branch protection.")
        elif DRY:
            print("  [dry-run] gh api -X PUT repos/.../branches/main/protection")
    print("Done.")


if __name__ == "__main__":
    main()
