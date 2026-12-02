"""Контроль гравировки и выдача комплекта, отдельно от исходников."""
from model import *
from PIL import Image
import xml.etree.ElementTree as ET
import zipfile,re
for key,name,sz in [('cover','Домик',(880,1012)),('fence','Ограда',(1056,528))]:
    Image.open(tmp/(key+'.ppm')).resize(sz,1).save(out/(name+'.png'))
def xml(name):return ET.parse(out/name).getroot()
m=json.loads((out/'geometry.json').read_text('utf8'))
def coords(el):
    return np.array([float(n) for n in re.findall(r'-?\d+(?:\.\d+)?',el.attrib['d'])]).reshape(-1,2)
(out/'Паспорт.txt').write_bytes(Path('kits/roza/notes.txt').read_bytes())
placed=[]
for n,sheet in enumerate(json.loads((out/'layout.json').read_text('utf8'))['sheets']):
    prefix=f'{n+1:02d}-CUT'
    only=xml(prefix+'.svg')
    cut,etch=xml(prefix+'-ENGRAVE.svg')
    assert ET.tostring(cut).strip()==ET.tostring(only[0]).strip()
    for group,eg,pl in zip(cut,etch,sheet['placements'],strict=True):
        part=next(p for p in m['parts'] if p['id']==pl['partId'])
        assert group.attrib['data-part']==eg.attrib['data-part']==part['id']
        placed.append(part['id'])
        outer,*holes=[coords(el) for el in group]
        p=P(outer,holes)
        assert p.is_valid and p.buffer(-.90).geom_type=='Polygon'
        for el,expected in zip(eg,part['etch'],strict=True):
            pts=coords(el)
            assert np.allclose(pts-[pl['x'],pl['y']],expected,atol=.000002,rtol=0)
            assert p.covers(L(pts))
assert len(set(placed))==len(placed)==75
files=list(sorted(out.glob('*.*')))+[Path('output/pdf/Роза ветров.pdf')]
target=Path('output/Роза-ветров-1.1.zip')
with zipfile.ZipFile(target,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=8) as z:
    for f in files:
        where='Раскрой/' if f.suffix in ('.dxf','.svg') else ('Геометрия/' if f.suffix=='.json' else '')
        z.write(f,where+f.name)
with zipfile.ZipFile(target) as z:
    assert z.testzip() is None
    print('Проверен архив',len(z.namelist()),'файлов',target.stat().st_size)
