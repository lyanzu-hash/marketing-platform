"""Extract only legacy film metadata from the running HTTP adapter, never execute it."""
import ast
import json
import re
import sys
from pathlib import Path

source = Path(sys.argv[1]).read_text('utf-8')
owner = re.search(r"getattr\(self,'owner',None\)=='([0-9a-f]{32})'", source)[1]
retired = json.loads(re.search(r'saved=new Set\((\[.*?\])\)', source)[1])
payload, = [n.value for n in ast.walk(ast.parse(source)) if isinstance(n, ast.Constant)
            and isinstance(n.value, bytes) and b'const films=' in n.value]
films = json.loads(re.search(rb'const films=(.*?);\r?\n', payload)[1])
specs = [[10.1,1280,720],[10.1,864,496],[10.1,864,496],[15.1,1280,720],[10.1,1280,720]]
if len(films) != len(specs) or not all(re.fullmatch('[a-f0-9]{32}', k) for k in retired):
    raise ValueError('Unexpected legacy metadata')
for film, spec in zip(films, specs):
    if set(film) != {'title','sha','size'} or not re.fullmatch('[a-f0-9]{64}', film['sha']):
        raise ValueError('Unexpected legacy film')
    film['spec'] = spec
# Only the original shared site should opt into this migration.
with Path(sys.argv[2]).open('x', encoding='utf-8') as output:
    json.dump(dict(shared_id=owner, film_owner=owner, films=films, retired=retired), output)
