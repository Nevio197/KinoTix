"""Compare a private, locally signed Tizen update to a previous trusted build.

Use only packages produced by this checkout or previously trusted project
builds. This is a release check for the Tizen Studio XML signature format.
It does not perform Samsung's device authorization or online revocation check.
"""

from argparse import ArgumentParser
from base64 import b64decode
from datetime import datetime, timezone
from hashlib import sha256, sha512
import json
from pathlib import Path
import re
import sys
from urllib.parse import unquote
from zipfile import ZipFile

from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding
from lxml import etree as xml

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from transport_paths import WORKER, WASM, neutral_wasm, relative_worker, validate


NS = '{http://www.w3.org/2000/09/xmldsig#}'
SIGS = {'author-signature.xml', 'signature1.xml'}
PARSER = xml.XMLParser(resolve_entities=False, no_network=True)


def check(value, reason):
    if not value:
        raise ValueError(reason)


def verify_signature(archive, signature, payload, current=False):
    root = xml.fromstring(archive.read(signature), PARSER)
    info = root.find(NS + 'SignedInfo')
    check(info.find(NS + 'CanonicalizationMethod').get('Algorithm') ==
          'http://www.w3.org/2001/10/xml-exc-c14n#', 'Unexpected canonicalization')
    check(info.find(NS + 'SignatureMethod').get('Algorithm') ==
          'http://www.w3.org/2001/04/xmldsig-more#rsa-sha512', 'Unexpected signature algorithm')
    certs = [x509.load_der_x509_certificate(b64decode(c.text)) for c in root.iter(NS + 'X509Certificate')]
    check(len(certs) >= 2, 'Incomplete certificate chain')
    if current:
        now = datetime.now(timezone.utc)
        for cert in certs:
            check(cert.not_valid_before_utc <= now <= cert.not_valid_after_utc, 'Certificate outside validity period')
    for child, parent in zip(certs, certs[1:]):
        child.verify_directly_issued_by(parent)
    signed_value = b64decode(root.findtext(NS + 'SignatureValue'))
    certs[0].public_key().verify(signed_value, xml.tostring(info, method='c14n', exclusive=True),
                                 padding.PKCS1v15(), hashes.SHA512())
    seen = set()
    for ref in info.iter(NS + 'Reference'):
        path = unquote(ref.get('URI'))
        check(path not in seen, 'Duplicate signed reference')
        seen.add(path)
        check(ref.find(NS + 'DigestMethod').get('Algorithm') ==
              'http://www.w3.org/2001/04/xmlenc#sha512', 'Unexpected digest method')
        if path == '#prop':
            targets = [node for node in root.iter() if node.get('Id') == 'prop']
            check(len(targets) == 1, 'Signature properties missing')
            check([node.get('Algorithm') for node in ref.iter(NS + 'Transform')] ==
                  ['http://www.w3.org/2006/12/xml-c14n11'], 'Unexpected property transform')
            # Studio's generated properties have no inherited xml:base or xml:id.
            # Bring the inherited default namespace into scope on the object.
            properties = xml.fromstring(xml.tostring(targets[0], with_tail=False), PARSER)
            data = xml.tostring(properties, method='c14n')
        else:
            check(path in payload and not list(ref.iter(NS + 'Transform')), 'Invalid payload reference')
            data = archive.read(path)
        check(sha512(data).digest() == b64decode(ref.findtext(NS + 'DigestValue')), 'Signed data differs')
    check(seen == payload | {'#prop'}, 'Signature does not cover complete payload')
    return [cert.fingerprint(hashes.SHA256()) for cert in certs]


def inspect(archive, signed, current):
    paths = [entry.filename for entry in archive.infolist() if not entry.is_dir()]
    check(len(set(paths)) == len(paths) and archive.testzip() is None, 'Damaged or ambiguous archive')
    check(set(paths) & SIGS == (SIGS if signed else set()), 'Unexpected signature set')
    config = xml.fromstring(archive.read('config.xml'), PARSER)
    app = config.find('{http://tizen.org/ns/widgets}application')
    ident = (config.get('id'), app.get('id'), app.get('package'), app.get('required_version'))
    version = tuple(int(n) for n in config.get('version').split('.'))
    payload = set(paths) - SIGS
    chains = []
    if signed:
        chains.append(verify_signature(archive, 'author-signature.xml', payload, current))
        chains.append(verify_signature(archive, 'signature1.xml', payload | {'author-signature.xml'}, current))
    public_config = json.loads(archive.read('supabase.json'))
    check(set(public_config) == {'url', 'publishableKey'} and
          re.fullmatch(r'sb_publishable_[\w-]+', public_config['publishableKey']),
          'Missing or unexpected account configuration')
    return version, ident, chains, payload


def verify(previous, signed, unsigned):
    with ZipFile(previous) as old, ZipFile(signed) as new, ZipFile(unsigned) as public:
        baseline = inspect(old, True, False)
        update = inspect(new, True, True)
        candidate = inspect(public, False, True)
        check(update[0] > baseline[0] and update[0] == candidate[0], 'Versions do not describe a forward update')
        check(update[1] == baseline[1] == candidate[1], 'Package or application ID changed')
        check(update[2] == baseline[2], 'Signing identity changed')
        check(update[3] == candidate[3], 'Unsigned and signed builds have different file sets')
        check(all(new.read(p) == public.read(p) for p in update[3]), 'Package payloads differ')
        validate({path: public.read(path) for path in candidate[3]})
        check(new.read(WORKER) == relative_worker(old.read(WORKER)), 'Trusted worker logic changed')
        check(new.read(WASM) == neutral_wasm(old.read(WASM)), 'Trusted WASM changed beyond SDK paths')
        for path in ['startup-intro.mp4', 'supabase.json', 'tizen-fetch.data']:
            check(new.read(path) == old.read(path), 'Previous trusted asset changed')
        print('PASS Same IDs, public account project, intro, CA bundle and both certificate chains')
        print('PASS No local paths, WebAssembly.validate and only SDK directories changed in the worker')
        print('PASS XML signatures, certificate dates, hashes, CRC and', len(update[3]), 'identical payload files')
        print('PASS', '.'.join(map(str, baseline[0])), '->', '.'.join(map(str, update[0])))
        for package in [unsigned, signed]:
            print(package.name, package.stat().st_size, sha256(package.read_bytes()).hexdigest())


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    for item in ['previous', 'signed', 'unsigned']:
        parser.add_argument(item, type=Path)
    args = parser.parse_args()
    verify(args.previous, args.signed, args.unsigned)
