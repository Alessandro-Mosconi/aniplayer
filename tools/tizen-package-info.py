#!/usr/bin/env python3
"""Read package identity and hash directly from the downloaded Tizen WGT."""
import hashlib
import json
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

path = Path(sys.argv[1])
digest = hashlib.sha256()
with path.open('rb') as source:
    for block in iter(lambda: source.read(1024 * 1024), b''):
        digest.update(block)
with zipfile.ZipFile(path) as archive:
    config = archive.read('config.xml')
root = ET.fromstring(config)
app = root.find('{http://tizen.org/ns/widgets}application')
if app is None:
    raise ValueError('Missing Tizen application in config.xml')
print(json.dumps({'version': root.attrib['version'], 'app_id': app.attrib['id'],
                  'package_id': app.attrib['package'], 'required_version': app.attrib['required_version'],
                  'size': path.stat().st_size, 'digest': 'sha256:' + digest.hexdigest()}))
