"""Minimal ASCII DXF reader: yields entities (dicts of group codes) from ENTITIES and BLOCKS."""
import sys, collections, pickle

def read_pairs(path):
    # Read code/value pairs; DXF file is ANSI_1252 encoded
    with open(path, 'r', encoding='cp1252', errors='replace') as fh:
        lines = fh.read().splitlines()
    for i in range(0, len(lines) - 1, 2):
        yield lines[i].strip(), lines[i + 1]

def parse(path):
    """Return (entities, blocks, layers).
    entities: list of (type, [(code,value),...]) in model space
    blocks: dict name -> {'base':(x,y), 'ents':[...]}"""
    section = None
    entities, blocks, layers = [], {}, {}
    cur = None          # current entity (type, pairs)
    cur_block = None    # current block name
    in_table_layer = False
    layer_rec = None
    for code, val in read_pairs(path):
        if code == '0':
            # close current entity
            if cur is not None:
                if section == 'ENTITIES':
                    entities.append(cur)
                elif section == 'BLOCKS' and cur_block is not None and cur[0] not in ('BLOCK', 'ENDBLK'):
                    blocks[cur_block]['ents'].append(cur)
                elif section == 'BLOCKS' and cur[0] == 'BLOCK':
                    d = dict(cur[1])
                    cur_block = d.get('2')
                    blocks[cur_block] = {'base': (float(d.get('10', 0)), float(d.get('20', 0))), 'ents': []}
                elif section == 'TABLES' and cur[0] == 'LAYER':
                    d = dict(cur[1])
                    layers[d.get('2')] = {'color': int(d.get('62', 7)), 'tc': d.get('420')}
            if val == 'ENDBLK':
                cur_block = None
            if val == 'SECTION':
                cur = ('SECTION', [])
                continue
            if val == 'ENDSEC':
                section = None
                cur = None
                continue
            cur = (val, [])
            continue
        if cur is not None and cur[0] == 'SECTION' and code == '2':
            section = val.strip()
            cur = None
            continue
        if cur is not None:
            cur[1].append((code, val.strip()))
    return entities, blocks, layers

if __name__ == '__main__':
    ents, blocks, layers = parse(sys.argv[1])
    with open(sys.argv[2], 'wb') as fh:
        pickle.dump((ents, blocks, layers), fh)
    cnt = collections.Counter()
    for t, p in ents:
        lay = dict(p).get('8', '?')
        cnt[(lay, t)] += 1
    for (lay, t), n in sorted(cnt.items()):
        print(f'{n:7d}  {t:12s} {lay}')
    print('blocks:', len(blocks), 'layers:', len(layers))
