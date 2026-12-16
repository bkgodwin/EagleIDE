"""Keep a live foreground supervisor while the backup worker suspends Flask.

The child has its own process group and, for an interactive launch, owns the
terminal until it exits. Suspending that child never stops the shell's direct
child (this supervisor). No application stores or credentials are opened here.
"""
import os
from pathlib import Path
import signal
import subprocess
import sys


def main():
    if os.name != "posix":
        raise SystemExit("Use python app.py on Windows")
    child = None
    pending = []

    def forward(signum, _frame):
        if child is None:
            pending.append(signum)
        else:
            try:
                os.killpg(child.pid, signum)
            except ProcessLookupError:
                pass

    for signum in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(signum, forward)
    # tcsetpgrp is allowed while restoring the terminal from a background group.
    signal.signal(signal.SIGTTOU, signal.SIG_IGN)
    terminal, original_group = None, None
    try:
        if sys.stdin.isatty():
            terminal = sys.stdin.fileno()
            original_group = os.tcgetpgrp(terminal)
            if original_group != os.getpgrp():
                terminal = None  # An intentionally backgrounded launch stays so.
        child = subprocess.Popen([sys.executable, str(Path(__file__).with_name("app.py")), *sys.argv[1:]],
                                 process_group=0)
        if terminal is not None:
            os.tcsetpgrp(terminal, child.pid)
            os.killpg(child.pid, signal.SIGCONT)  # Release an early terminal read.
        for signum in pending:
            forward(signum, None)
        code = child.wait()
        return code if code >= 0 else 128 - code
    finally:
        if terminal is not None:
            os.tcsetpgrp(terminal, original_group)
        if child is not None and child.poll() is None:
            forward(signal.SIGTERM, None)
            child.wait()


if __name__ == "__main__":
    raise SystemExit(main())
