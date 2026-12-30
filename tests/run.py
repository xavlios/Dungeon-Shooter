"""Run tests/index.html in headless Microsoft Edge and report the result.

Exit code: 0 all passed, 1 test failures, 2 the suite could not be run properly.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path

TIMEOUT = 90  # seconds
PARTS = min(4, os.cpu_count() or 1)  # browsers at once, each with its share of the tests; more was slower
PAGE = Path(__file__).resolve().parent / "index.html"


def find_edge():
    for var in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
        base = os.environ.get(var)
        if base:
            exe = Path(base, "Microsoft", "Edge", "Application", "msedge.exe")
            if exe.is_file():
                return str(exe)
    return shutil.which("msedge")


class ResultParser(HTMLParser):
    """Collects the text of <pre id="results" data-done="true">."""

    def __init__(self):
        super().__init__()
        self.inside = False
        self.done = False
        self.text = ""

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "pre" and attrs.get("id") == "results":
            self.inside = True
            self.done = attrs.get("data-done") == "true"

    def handle_endtag(self, tag):
        if tag == "pre":
            self.inside = False

    def handle_data(self, data):
        if self.inside:
            self.text += data


def remove(folder):
    # Edge can hold files for a moment after it exits.
    for _ in range(20):
        shutil.rmtree(folder, ignore_errors=True)
        if not os.path.exists(folder):
            return
        time.sleep(0.25)
    print(f"warning: could not remove {folder}", file=sys.stderr)


def dump_dom(edge, part):
    """Return (dom, stderr log, timed out)."""
    temp = tempfile.mkdtemp(prefix="dungeon-tests-")
    try:
        out_path, err_path = Path(temp, "dom.html"), Path(temp, "log.txt")
        with open(out_path, "wb") as out, open(err_path, "wb") as err:
            process = subprocess.Popen(
                [
                    edge, "--headless=new", "--disable-gpu", "--no-first-run",
                    "--no-default-browser-check", "--disable-extensions",
                    "--enable-logging=stderr", f"--user-data-dir={Path(temp, 'profile')}",
                    "--dump-dom", f"{PAGE.as_uri()}?part={part}/{PARTS}",
                ],
                stdin=subprocess.DEVNULL, stdout=out, stderr=err,
            )
            timed_out = False
            try:
                process.wait(timeout=TIMEOUT)
            except subprocess.TimeoutExpired:
                timed_out = True
            finally:
                if process.poll() is None:
                    # Only the process tree started above.
                    subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"],
                                   capture_output=True)
                    process.wait(timeout=15)
        return (out_path.read_text("utf-8", "replace"),
                err_path.read_text("utf-8", "replace"), timed_out)
    finally:
        remove(temp)


def run_part(edge, part):
    """Return the part's result, or None after printing why there is none."""
    dom, log, timed_out = dump_dom(edge, part)
    parser = ResultParser()
    parser.feed(dom)
    parser.close()
    if timed_out or not parser.done:
        why = f"no result within {TIMEOUT} s" if timed_out else "Edge exited without a result"
        print(f"ERROR: the test page never finished ({why})")
        started = re.findall(r'"RUN (.*?)", source:', log)
        if started:
            print(f"Last test started: {started[-1]}")
        return None
    return json.loads(parser.text)


def main():
    sys.stdout.reconfigure(errors="replace")
    edge = find_edge()
    if not edge:
        print("ERROR: Microsoft Edge was not found")
        return 2

    with ThreadPoolExecutor(PARTS) as pool:
        results = list(pool.map(lambda part: run_part(edge, part), range(PARTS)))
    finished = [r for r in results if r]

    # Problems with the page itself are reported by every part: show them once.
    failures = {(f["name"], f["message"]) for r in finished for f in r["failures"]}
    for name, message in sorted(failures):
        print(f"FAIL {name}\n     {message}")
    if "--times" in sys.argv:
        for ms, name in sorted((t for r in finished for t in r["times"]), reverse=True)[:12]:
            print(f"{ms:6} ms  {name}")
    print(f"PASS {sum(r['pass'] for r in finished)} / FAIL {len(failures)}")
    if len(finished) < PARTS:
        return 2
    ran = sum(r["tests"] for r in finished)
    if ran == 0 or any(r["all"] != ran for r in finished):
        print(f"ERROR: {ran} tests ran, not all of them")
        return 2
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
