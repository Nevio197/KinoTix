"""Remove SDK build directories without relocating any WASM string or instruction."""

from argparse import ArgumentParser
from pathlib import Path
import re
import subprocess


DATA = b'tizen-fetch.data'
WORKER = 'tizen-fetch.js'
WASM = 'tizen-fetch.wasm'
# Emscripten creates /home/web_user in its virtual filesystem.
PRIVATE = re.compile(
    rb'[/\\]+(?:(?:Users|Volumes|Documents|Desktop|Downloads|private|var/folders|tmp|'
    rb'\.kinoger-ports|\.emscripten_ports)[/\\]+|home[/\\]+(?!web_user(?:["/\\\0]|$)))',
    re.IGNORECASE)
SENSITIVE = re.compile(
    rb'-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----|'
    rb'sb_secret_|service_role|eyJ[\w-]{25,}\.eyJ[\w-]{25,}\.[\w-]{20,}|'
    rb'(?:catalog|media|widget)\.example\.org|\.kinotix-qa(?:[/\\]|$)|'
    rb'"(?:refresh_token|access_token)"\s*:\s*"[A-Za-z0-9._-]{32,}"')
# The Samsung fastcomp ports include __FILE__ values in error messages. Match
# only absolute build prefixes followed by the expected curl or OpenSSL tree.
SOURCE = re.compile(
    rb'(?P<prefix>/(?:Users|home|Volumes|private|tmp|opt|build|usr)/[\x20-\x7e]{1,2048}?'
    rb'/(?:\.kinoger-ports|\.emscripten_ports|ports)/)'
    rb'(?:(?:crypto|ssl)/openssl-[\w.-]+|curl/curl-[\w.-]+)/[\w./-]+\.[ch](?=\0|\Z)')


def check_paths(name, data):
    if PRIVATE.search(data) or b'file:///' in data:
        raise ValueError(f'Local build path in {name}. Refusing to package it.')


def relative_worker(data):
    names = re.findall(rb'var PACKAGE_NAME="([^"\0\r\n]+)";', data)
    if len(names) != 1 or names[0].replace(b'\\', b'/').split(b'/')[-1] != DATA:
        raise ValueError('Unrecognized Emscripten data package.')
    # The dependency must have the same identifier when added and removed.
    for prefix in (b'var PACKAGE_NAME="', b'Module["addRunDependency"]("datafile_',
                   b'Module["removeRunDependency"]("datafile_'):
        original = prefix + names[0] + b'"'
        if data.count(original) != 1:
            raise ValueError('Unrecognized Emscripten dependency identifier.')
        data = data.replace(original, prefix + DATA + b'"')
    check_paths(WORKER, data)
    return data


def segments(data):
    """Yield byte ranges for data payloads, excluding section headers and offsets."""
    if data[:8] != b'\0asm\1\0\0\0':
        raise ValueError('Unsupported WebAssembly format.')
    position = 8
    limit = len(data)

    def number():
        nonlocal position
        value = 0
        for shift in range(0, 35, 7):
            if position >= limit:
                raise ValueError('Truncated WASM integer.')
            byte = data[position]
            position += 1
            value |= (byte & 127) << shift
            if byte < 128:
                return value
        raise ValueError('Invalid WASM integer.')

    while position < len(data):
        kind = data[position]
        position += 1
        size = number()
        limit = position + size
        if limit > len(data):
            raise ValueError('Truncated WASM section.')
        if kind == 11:
            for _ in range(number()):
                mode = number()
                if mode != 0 or data[position:position + 1] != b'\x41':
                    raise ValueError('Unsupported Samsung WASM data segment.')
                position += 1
                number()  # i32.const offset
                if data[position:position + 1] != b'\x0b':
                    raise ValueError('Unsupported WASM data offset.')
                position += 1
                count = number()
                if position + count > limit:
                    raise ValueError('Truncated WASM data segment.')
                yield position, position + count
                position += count
            if position != limit:
                raise ValueError('Unexpected trailing WASM data.')
        position = limit
        limit = len(data)


def neutral_wasm(data):
    output = bytearray(data)
    for start, end in segments(data):
        for match in SOURCE.finditer(data[start:end]):
            left, right = match.span('prefix')
            # Keep even suffix pointers valid. Only overwrite the directory
            # prefix, retaining every string length and original terminator.
            replacement = b'build/' + b'_' * (right - left - 13) + b'/ports/'
            if len(replacement) != right - left:
                raise ValueError('Unexpected SDK directory length.')
            output[start + left:start + right] = replacement
    result = bytes(output)
    check_paths(WASM, result)
    return result


def validate(files):
    for name, data in files.items():
        check_paths(name, data)
        if SENSITIVE.search(data):
            raise ValueError(f'Private configuration or test data in {name}. Refusing to package it.')
    if relative_worker(files[WORKER]) != files[WORKER]:
        raise ValueError('Worker package identifier must be relative.')
    if neutral_wasm(files[WASM]) != files[WASM]:
        raise ValueError('Unexpected source directory in WebAssembly.')
    subprocess.run(['node', '-e',
                    'if (!WebAssembly.validate(require("node:fs").readFileSync(0))) process.exit(1)'],
                   input=files[WASM], check=True)


def prepare(directory):
    files = {name: (directory / name).read_bytes() for name in (WORKER, WASM, DATA.decode())}
    files[WORKER] = relative_worker(files[WORKER])
    files[WASM] = neutral_wasm(files[WASM])
    validate(files)
    for name in (WORKER, WASM):
        (directory / name).write_bytes(files[name])


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    prepare(parser.parse_args().directory)
