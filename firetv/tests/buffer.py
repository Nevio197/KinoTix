#!/usr/bin/env python3
"""Verify an HLS stall or MP4 video preflight with a second account as an RPC observer."""
import hashlib
import http.client
import json
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.parse import urlparse

from live import Client, COMPONENT, PACKAGE, ROOT


class Account:
    def __init__(self, path):
        private = Path(path)
        if private.stat().st_mode & 0o077:
            raise ValueError('Private QA session required')
        session = json.loads(private.read_bytes())
        self.owner = session['id']
        config = json.loads((ROOT / 'app/supabase.json').read_bytes())
        origin = urlparse(config['url'])
        if origin.scheme != 'https' or not re.fullmatch(r'[a-z0-9-]+\.supabase\.co', origin.netloc):
            raise ValueError('Unexpected QA service')
        self.client = http.client.HTTPSConnection(origin.netloc, timeout=6)
        self.headers = {'Content-Type': 'application/json', 'apikey': config['publishableKey'],
                        'Authorization': 'Bearer ' + session['access']}

    def call(self, operation, expected_error=None):
        self.client.request('POST', '/rest/v1/rpc/kinotix_room', json.dumps({'p': operation}), self.headers)
        response = self.client.getresponse()
        data = response.read(200_000)
        if response.status != 200:
            raise RuntimeError('Room service HTTP ' + str(response.status))
        value = json.loads(data)
        if expected_error is not None:
            if not value.get('ok') and value.get('error') == expected_error:
                return value
            raise RuntimeError('Expected operation to be denied: ' + operation['op'])
        if not value.get('ok'):
            raise RuntimeError('Rejected QA operation ' + operation['op'])
        return value


def verify(serial, first, second, *, video=False, anchor=False):
    role = 'room-video-live' if video else 'room-buffer-return-live' if anchor else 'room-buffer-live'
    tv = Client(role, serial, first)
    if 'KinoTix' not in subprocess.check_output([*tv.adb, 'emu', 'avd', 'name']).decode():
        raise ValueError('Isolated KinoTix AVD required')
    host, peer = Account(first), Account(second)
    if host.owner == peer.owner:
        raise ValueError('Separate accounts required')
    room, media, last = None, None, 0
    ready = stalls = 0
    paused = resumed = anchored = False
    missing = blocked = started = False
    files = ['files/qa-buffer-out.json', 'files/qa-buffer-in.json', 'files/qa-buffer-in.json.tmp',
             'files/qa-buffer.tmp']
    tv.shell('am', 'force-stop', PACKAGE)
    tv.shell('run-as', PACKAGE, 'mkdir', '-p', 'files')
    tv.shell('run-as', PACKAGE, 'rm', '-f', *files)
    process = subprocess.Popen([*tv.adb, 'shell', 'am', 'instrument', '-w',
                                '-e', 'role', role, COMPONENT],
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    expires, ping = time.monotonic() + 85, 0
    try:
        while process.poll() is None:
            if time.monotonic() > expires:
                raise TimeoutError('Room test timed out')
            time.sleep(.045)
            if room and time.monotonic() > ping:
                peer.call(dict(op='state', room=room))
                ping = time.monotonic() + 4
            try:
                message = json.loads(tv.shell('run-as', PACKAGE, 'cat', files[0]))
            except (subprocess.CalledProcessError, json.JSONDecodeError):
                continue
            if message['seq'] <= last:
                continue
            last = message['seq']
            request = message['request']
            op = request['op']
            if op == 'create':
                media = request['media']
                expected = 'n' + hashlib.sha256(b'spurprobe|2026' if video else b'pufferprobe|2026').hexdigest()
                if room or media['id'] != expected or request.get('mode') != 'watch':
                    raise ValueError('Unexpected room fixture')
                response = host.call(request)
                room = response['room']
                peer.call(dict(op='join', code=response['code'], items=[expected]))
                ping = time.monotonic() + 4
            else:
                allowed = ('state','ready','start') if video else ('state','ready','buffer')
                if not room or request.get('room') != room or op not in allowed:
                    raise ValueError('Unexpected QA operation')
                if video and op == 'start' and not (blocked and ready == 1):
                    raise ValueError('Unexpected early start')
                if anchor and op == 'buffer' and request.get('buffering'):
                    before = host.call(dict(op='state',room=room))
                    if not before['playing'] or request.get('rev') != before['rev']:
                        raise RuntimeError('No matching moving clock')
                    # Model transmission latency before delivery, separately
                    # from the slow acknowledgement in the Android process.
                    time.sleep(.65)
                response = host.call(request)
            if video and op == 'ready' and not request.get('ready'):
                state = peer.call(dict(op='state',room=room))
                missing = not state['started'] and any(person['host'] and not person['ready']
                        and person['reason'] == 'missing' for person in state['members'])
                if not missing:
                    raise RuntimeError('The observer did not see the missing video')
                host.call(dict(op='start',room=room,rev=state['rev'],position=0),expected_error='waiting')
                blocked = True
            if op == 'ready' and request.get('ready'):
                ready += 1
                if video:
                    if not (blocked and ready == 1 and abs(request['duration'] - 90) <= .05):
                        raise RuntimeError('Audio accepted or duration mismatch')
                    peer.call(dict(op='ready',room=room,ready=True,media=media,duration=90))
                    response = host.call(dict(op='state',room=room))
                    if response['started'] or not all(person['ready'] for person in response['members']):
                        raise RuntimeError('Both participants must wait for Play')
                elif ready == 1:
                    peer.call(dict(op='ready',room=room,ready=True,media=media,duration=request['duration']))
                    state = host.call(dict(op='state',room=room))
                    response = host.call(dict(op='start',room=room,rev=state['rev'],position=0))
                else:
                    resumed = peer.call(dict(op='state',room=room))['playing']
            if video and op == 'start':
                started = peer.call(dict(op='state',room=room))['started']
            if op == 'buffer' and request.get('buffering'):
                stalls += 1
                state = peer.call(dict(op='state',room=room))
                paused = not state['playing'] and any(person['buffering'] for person in state['members'])
                if anchor:
                    sample = request['position']
                    projected = before['position'] + max(0, response['now'] - before['at']) / 1000
                    anchored = (.2 <= projected - sample <= 3 and abs(response['position'] - sample) <= .001
                                and abs(state['position'] - sample) <= .001)
                    print('sample',sample,'host',response['position'],'peer',state['position'],
                          'moving clock',round(projected,3),'revision',request['rev'])
            if anchor and op == 'buffer' and not request.get('buffering'):
                resumed = peer.call(dict(op='state',room=room))['playing']
            tv.store('buffer-in', json.dumps({'seq': last, 'response': response}).encode())
        output = process.stdout.read().decode()
        for line in output.splitlines():
            if line.startswith('INSTRUMENTATION_RESULT:'):
                print(line)
        final = bool(room and peer.call(dict(op='state',room=room))['playing'])
        if video:
            print('missing',missing,'early start blocked',blocked,'ready',ready,'started',started,'playing',final)
            if 'result=ok' not in output or ready != 1 or not (missing and blocked and started and final):
                raise RuntimeError('Video preflight was not confirmed')
            return
        print('ready',ready,'stalls',stalls,'peer pause',paused,'resumed',resumed,'peer playing',final)
        if anchor and not anchored:
            raise RuntimeError('Server anchor did not match the sampled position')
        if 'result=ok' not in output or ready != (1 if anchor else 2) or stalls != 1 or not (paused and resumed and final):
            raise RuntimeError('Shared HLS stall was not recovered')
    finally:
        if process.poll() is None:
            tv.shell('am','force-stop',PACKAGE)
            process.wait(8)
        tv.shell('run-as',PACKAGE,'rm','-f',*files)
        for account in (peer,host):
            try:
                if room:
                    account.call(dict(op='leave',room=room))
            except Exception:
                print('One QA room leave could not be confirmed')
            finally:
                account.client.close()


if __name__ == '__main__':
    if len(sys.argv) != 4 and not (len(sys.argv) == 5 and sys.argv[4] in ('--video','--anchor')):
        sys.exit('buffer.py emulator-PORT session-a.json session-b.json [--video|--anchor]')
    verify(*sys.argv[1:4], video='--video' in sys.argv[4:], anchor='--anchor' in sys.argv[4:])
