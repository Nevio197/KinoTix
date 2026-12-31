#!/usr/bin/env python3
"""Exercise one temporary QA user on two Android TV emulators. No credential command-line arguments."""
from pathlib import Path
import os
import re
import sys
from live import Client, PACKAGE, COMPONENT


def check(role, serial, session):
    client = Client(role, serial, session)
    client.shell('am', 'force-stop', PACKAGE)
    client.shell('run-as', PACKAGE, 'mkdir', '-p', 'files')
    try:
        client.store('session', Path(session).read_bytes())
        relay = os.environ.get('KINOTIX_QA_PROXY_PORT', '')
        flags = ['-e', 'proxyPort', str(int(relay))] if relay else []
        out = client.shell('am', 'instrument', '-w', *flags, '-e', 'role', role, COMPONENT, timeout=95)
        assert 'INSTRUMENTATION_RESULT: result=ok' in out, [
            line for line in out.splitlines() if line.startswith('INSTRUMENTATION_RESULT: error=')]
        print(role, re.search(r'checks=(\d+)', out).group(1), 'passed')
    finally:
        client.close()


if __name__ == '__main__':
    if len(sys.argv) != 4 or sys.argv[1] == sys.argv[2]:
        sys.exit('profile.py emulator-PORT emulator-PORT session-a.json')
    check('profile-write', sys.argv[1], sys.argv[3])
    check('profile-read', sys.argv[2], sys.argv[3])
