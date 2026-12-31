#!/usr/bin/env python3
"""Two isolated Android TV emulators. Use only short-lived QA accounts."""
import concurrent.futures
import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import sys
import time

PACKAGE = 'de.kinotix.firetv'
COMPONENT = f'{PACKAGE}.qa/{PACKAGE}.TvChecks'
ROOT = Path(__file__).resolve().parents[2]
REPORT = ROOT / os.environ.get('KINOTIX_FIRETV_QA_DIR','dist/firetv-qa')
pool = concurrent.futures.ThreadPoolExecutor(max_workers=4)


def safe(state):
    return {k: v for k, v in state.items() if k not in ('code', 'room', 'elapsed', 'server')}


class Client:
    def __init__(self, name, serial, session):
        if not re.fullmatch('emulator-[0-9]+', serial):
            raise ValueError('Tests are limited to emulators')
        self.name = name
        self.adb = ['adb', '-s', serial]
        self.seq = 0
        self.session = Path(session)
        self.process = None
        if self.session.stat().st_mode & 0o077:
            raise ValueError('A private session file (0600) is required')
        if self.shell('getprop', 'ro.kernel.qemu').strip() != '1':
            raise ValueError('Not a QA emulator')

    def shell(self, *args, timeout=10):
        return subprocess.check_output([*self.adb, 'shell', '-T', *args],
                                       timeout=timeout, stderr=subprocess.DEVNULL).decode()

    def store(self, name, data):
        path = f'files/qa-{name}.json'
        subprocess.run([*self.adb, 'shell', '-T', 'run-as', PACKAGE, 'tee', path + '.tmp'],
                       input=data, timeout=10, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.shell('run-as', PACKAGE, 'mv', path+'.tmp', path)

    def start(self):
        self.shell('am', 'force-stop', PACKAGE)
        self.shell('run-as', PACKAGE, 'mkdir', '-p', 'files')
        self.shell('run-as', PACKAGE, 'rm', '-f', 'files/qa-state.json', 'files/qa-action.json')
        self.store('session', self.session.read_bytes())
        relay = os.environ.get('KINOTIX_QA_PROXY_PORT','')
        flags = ['-e','proxyPort',str(int(relay))] if relay else []
        flags.extend(['-e','format',os.environ.get('KINOTIX_QA_FORMAT','webm')])
        self.process = subprocess.Popen([*self.adb, 'shell', 'am', 'instrument', '-w', *flags,
                                         '-e', 'role', self.name, COMPONENT],
                                        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        self.wait(lambda s: s['seq'] == 0, 'runner start')

    def status(self):
        if self.process.poll() is not None:
            out = self.process.stdout.read().decode()
            print(self.name, [line for line in out.splitlines() if line.startswith('INSTRUMENTATION_RESULT: error=')])
            raise RuntimeError('Runner stopped')
        try:
            return json.loads(self.shell('run-as', PACKAGE, 'cat', 'files/qa-state.json'))
        except (subprocess.CalledProcessError, json.JSONDecodeError):
            return {}

    def wait(self, criterion, description, seconds=38):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            state = self.status()
            if state and criterion(state):
                return state
            time.sleep(.16)
        raise RuntimeError((self.name, description, safe(state)))

    def send(self, op, **values):
        self.seq += 1
        self.store('action', json.dumps(dict(seq=self.seq, op=op, **values)).encode())
        return self.wait(lambda state: state['seq'] == self.seq, op)

    def press(self, key):
        self.shell('input', 'keyevent', 'KEYCODE_'+key)

    def close(self):
        if self.process and self.process.poll() is None:
            self.store('action', b'{"seq":-1,"op":"stop"}')
            try:
                self.process.wait(5)
            except subprocess.TimeoutExpired:
                self.shell('am', 'force-stop', PACKAGE)
        self.shell('run-as', PACKAGE, 'rm', '-f', 'files/qa-session.json', 'files/qa-action.json',
                   'files/qa-state.json', 'files/qa-action.json.tmp', 'files/qa-session.json.tmp')

    def network(self, enabled):
        action = 'enable' if enabled else 'disable'
        self.shell('svc', 'wifi', action)


def parallel(*actions):
    futures = [pool.submit(fn) for fn in actions]
    return [f.result() for f in futures]


def exercise(a, b):
    report = {'checks': [], 'sample_groups': [], 'format':os.environ.get('KINOTIX_QA_FORMAT','webm'),
              'relay':bool(os.environ.get('KINOTIX_QA_PROXY_PORT')), 'deviations':[]}

    def ok(text):
        print('OK:', text, flush=True)
        report['checks'].append(text)

    def both(check, text, seconds=28):
        parallel(lambda: a.wait(check, text, seconds), lambda: b.wait(check, text, seconds))
        ok(text)

    def measure(text, count=10):
        # Both players reported running. Keep the first three seconds visible,
        # then apply the acceptance thresholds to a separate settled window.
        started = time.monotonic()
        warmup = []
        readings = []
        drift, raw, interrupted = [], [], 0
        while len(drift) < count:
            x, y = parallel(a.status, b.status)
            offset = time.monotonic() - started
            if not x.get('connected') or not y.get('connected') or not x.get('started') or not y.get('started'):
                raise RuntimeError((text, safe(x), safe(y)))
            paused = not x.get('playing') or not y.get('playing')
            delta = abs(x['position'] - y['position'])
            corrected = abs((x['position'] - x['server']) - (y['position'] - y['server']))
            frame_diff = None
            if report['format']=='optical':
                if all(state['frame']>=0 and 0 <= state['server']-state['measured']<380 for state in (x,y)):
                    frame_diff = abs((x['frame']-x['measured'])-(y['frame']-y['measured']))
            readings.append(dict(t_ms=round(offset*1000), a_ms=x['position'], b_ms=y['position'],
                              frame_a=x['frame'],frame_b=y['frame'],frame_delta=frame_diff,
                              a_seeking=x['seeking'], b_seeking=y['seeking'], drift_ms=corrected,
                              native_a=x['native'],native_b=y['native'],native_delta=abs(x['native']-y['native'])))
            if offset < 3:
                warmup.append(dict(t_ms=round(offset*1000), raw_ms=delta, drift_ms=corrected, interrupted=paused))
            else:
                interrupted += int(paused)
                raw.append(delta)
                drift.append(corrected)
            time.sleep(.17)
        stats = dict(label=text, n=count, median_ms=statistics.median(drift), max_ms=max(drift),
                     max_raw_ms=max(raw), interrupted=interrupted, samples_ms=drift, raw_ms=raw,
                     warmup=warmup, readings=readings, warmup_max_ms=max(s['drift_ms'] for s in warmup))
        if report['format']=='optical':
            values = [r['frame_delta'] for r in readings if r['t_ms']>=3000 and r['frame_delta'] is not None]
            stats.update(frame_n=len(values),frame_max_ms=max(values) if values else None,
                         frame_median_ms=statistics.median(values) if values else None)
            if len(values)<count or max(values)>1000:
                report['deviations'].append(text + ' frame')
        print('Drift:', {k:v for k,v in stats.items() if not isinstance(v,list)}, flush=True)
        report['sample_groups'].append(stats)
        (REPORT/'measurements-progress.json').write_text(json.dumps(report,indent=2))
        if max(drift) > 1000 or max(raw) > 1000 or interrupted > 2:
            report['deviations'].append(text)

    parallel(a.start, b.start)
    a.send('begin', name='Ost')
    host = a.wait(lambda s: s['ready'] and s['host'], 'host ready',60)
    probe = b.send('denied', room=host['room'])
    assert probe['denied']
    ok('uninvited account cannot read room')
    b.send('unavailable')
    b.send('join', code=host['code'])
    b.wait(lambda s: s['reason'] == 'missing' and not s['ready'], 'source absent')
    a.wait(lambda s: s['members'] == 2 and not s['all'], 'blocked start')
    ok('missing source blocks start')
    b.send('short')
    b.send('retry')
    b.wait(lambda s: s['reason'] == 'version' and not s['ready'], 'wrong cut')
    ok('55s vs 90s blocked')
    b.send('normal')
    b.send('retry')
    both(lambda s: s['all'] and not s['started'] and s['episode'] == 1, 'two preloaded paused players')
    for mode in ('saved', 'code', 'inactive'):
        # Hold the real source resolver, leaving both RPC clients running.
        # During this window no earlier ready status may authorize a start.
        b.send('hold-lookup')
        try:
            if mode == 'inactive':
                b.send('pause-lobby')
                b.send('unavailable')
                time.sleep(16.5)
                b.send('resume-lobby')
            else:
                b.send('disconnect')
                if mode == 'saved':
                    b.send('dashboard')
                    b.send('click', text='Letzten Raum wieder öffnen')
                else:
                    b.send('join',code=host['code'])
            b.wait(lambda s: s['reason']=='recheck' and not s['ready'] and not s['started'], mode+' recheck')
            a.wait(lambda s: not s['all'] and s['members']==2 and not s['started'], mode+' blocked start')
            ok(mode+' lobby re-entry requires fresh local check')
        finally:
            b.send('release-lookup')
        if mode == 'inactive':
            b.wait(lambda s: s['reason']=='missing' and not s['ready'], 'expired source not reused')
            ok('no stale ready after long absence and missing source')
            b.send('normal')
            b.send('retry')
        both(lambda s: s['all'] and not s['started'] and s['duration']>0, mode+' lobby ready after preflight')
    a.press('DPAD_CENTER')
    a.wait(lambda s: s['started'] and not s['playing'], 'countdown')
    both(lambda s: s['playing'], 'countdown and start')
    measure('initial')
    b.press('MEDIA_PAUSE')
    both(lambda s: s['connected'] and not s['scheduled'] and not s['playing'] and s['started'], 'guest pause')
    time.sleep(1.2)
    x, y = parallel(a.status, b.status)
    assert abs(x['position'] - y['position']) < 1000, (safe(x), safe(y))
    b.press('MEDIA_FAST_FORWARD')
    both(lambda s: s['position'] > y['position'] + 9000 and not s['playing'], 'paused seek')
    x, y = parallel(a.status,b.status)
    parallel(lambda:a.press('MEDIA_FAST_FORWARD'),lambda:b.press('MEDIA_FAST_FORWARD'))
    both(lambda s: not s['playing'] and s['position']>y['position']+9000 and s['position']<y['position']+22000,
         'concurrent seeks converge')
    time.sleep(1.2)
    a.press('MEDIA_PLAY')
    both(lambda s: s['playing'], 'host resume')
    measure('after seek')
    a.send('lock')
    both(lambda s: s['locked'], 'host lock')
    b.press('MEDIA_PAUSE')
    time.sleep(1.4)
    both(lambda s: s['playing'], 'guest command blocked')
    a.send('lock')
    both(lambda s: not s['locked'], 'unlock')
    b.send('buffer', value=True)
    both(lambda s: not s['playing'], 'shared stall (simulated player callback)')
    b.send('buffer', value=False)
    both(lambda s: s['playing'], 'shared stall recovery')
    measure('stall')
    try:
        b.network(False)
        b.wait(lambda s: not s['connected'] and not s['playing'], 'network loss')
        ok('guest offline')
    finally:
        b.network(True)
    both(lambda s: s['playing'] and s['connected'], 'network recovered', 40)
    measure('network')
    b.send('disconnect')
    b.send('restore')
    both(lambda s: s['playing'] and s['all'], 'saved room rejoin')
    measure('rejoin')
    b.send('leave')
    b.wait(lambda s: not s['active'], 'separate exit')
    a.wait(lambda s: s['members']==1 and s['playing'], 'host still plays')
    b.send('join',code=host['code'])
    both(lambda s: s['members']==2 and s['playing'] and s['all'], 'join running room')
    measure('late join')
    a.press('MEDIA_NEXT')
    both(lambda s: s['episode'] == 2 and s['all'] and not s['started'], 'episode change and recheck')
    a.press('DPAD_CENTER')
    both(lambda s: s['playing'], 'second episode')
    measure('second episode')
    a.send('leave')
    b.wait(lambda s: s['host'] and s['members'] == 1, 'host transfer')
    ok('host left')
    b.send('leave')
    both(lambda s: not s['active'], 'room ended')
    a.send('match')
    host = a.wait(lambda s: s['host'] and s['mode'] == 'match', 'match created')
    b.send('join', code=host['code'])
    both(lambda s: s['mode'] == 'match' and s['items'] == 2, 'availability intersection')
    a.send('click', text='Später')
    a.wait(lambda s: s['votes'] == 1, 'defer')
    assert b.status()['votes'] == 0
    ok('private vote')
    b.send('click', text='Nein')
    b.wait(lambda s: s['votes'] == 1, 'no vote')
    b.send('disconnect')
    b.send('restore')
    b.wait(lambda s: s['votes'] == 1 and s['mode'] == 'match', 'restore votes')
    ok('matching re-entry')
    parallel(lambda: a.send('click',text='Ja'), lambda: b.send('click',text='Ja'))
    both(lambda s: s['matches'] == 1 and s['votes'] == 2, 'simultaneous yes votes')
    b.send('click',text='Together starten')
    both(lambda s: s['mode'] == 'watch' and s['all'] and s['imdb'], 'mutual IMDb match into Together')
    a.press('DPAD_CENTER')
    both(lambda s: s['playing'], 'movie after match')
    measure('after match')
    a.send('leave')
    b.send('leave')
    both(lambda s: not s['active'], 'clean exit')
    return report


if __name__ == '__main__':
    if len(sys.argv) != 5 or sys.argv[1] == sys.argv[3]:
        sys.exit('live.py emulator-PORT session-a.json emulator-PORT session-b.json')
    if os.environ.get('KINOTIX_QA_FORMAT','webm') not in ('webm','mp4','optical'):
        raise ValueError('Select webm, mp4 or optical')
    left = Client('a', sys.argv[1], sys.argv[2])
    right = Client('b', sys.argv[3], sys.argv[4])
    if json.loads(left.session.read_bytes())['id'] == json.loads(right.session.read_bytes())['id']:
        raise ValueError('Two distinct QA accounts required.')
    try:
        measurements = exercise(left, right)
        (REPORT/('measurements-'+measurements['format']+'.json')).write_text(json.dumps(measurements, indent=2))
        if measurements['deviations']:
            raise AssertionError(('drift or interruption limit exceeded', measurements['deviations']))
        (REPORT/'measurements.json').write_text(json.dumps(measurements, indent=2))
    finally:
        parallel(left.close, right.close)
