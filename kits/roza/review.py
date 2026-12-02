"""Рендер всех страниц в натуральном размере и проверка полей."""
from pathlib import Path
import pypdfium2 as pdf
import pdfplumber
from PIL import Image,ImageChops
f=Path('output/pdf/Роза ветров.pdf')
tmp=Path('.tmp/roza')
doc=pdf.PdfDocument(f)
assert len(doc)==37
with pdfplumber.open(f) as pages:
    for j,p in enumerate(pages.pages):
        assert abs(p.width/72*25.4-297)<.001 and abs(p.height/72*25.4-210)<.001
        assert all(c['size']>=9.99 for c in p.chars)
        print(j+1, p.extract_text().splitlines()[0][:45])
        im=doc[j].render(scale=120/72).to_pil().convert("RGB")
        l,t,r,b=ImageChops.difference(im,Image.new("RGB",im.size,"white")).getbbox()
        if min(l,t,im.width-r,im.height-b)<7*120/25.4:print("FIELD",j+1,l,t,r,b)
        im.save(tmp/f'page{j+1}.png')
        if j%6==0:grid=Image.new('RGB',(1196,1272),'#dddddd')
        grid.paste(im.resize((594,420),1),((j%2)*598,(j%6//2)*424))
        if j%6==5 or j==len(doc)-1:grid.save(tmp/f'grid{j//6}.png')
