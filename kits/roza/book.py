"""Печатная инструкция. Все виды построены по model.py."""
from model import *
from steps import steps
from PIL import Image
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics as fm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor as col
from collections import Counter
folder=Path('output/pdf')
folder.mkdir(parents=True,exist_ok=True)
import sys
assembly='--assembly' in sys.argv
cv=Canvas(str(folder/('Роза ветров — сборка.pdf' if assembly else 'Роза ветров.pdf')),pagesize=(297*mm,210*mm),invariant=1)
cv.setTitle('Роза ветров • сборка домика • 1.1.0')
cv.setAuthor('Home Wood Studio')
for nm,f in [('R','segoeui'),('B','seguisb'),('H','georgia')]:
    fm.registerFont(TTFont(nm,'C:/Windows/Fonts/'+f+'.ttf'))
ink='#193D38';teal='#00665F';pale='#E7F4F1';gold='#F3D39E';dark='#63361F'
muted='#49635E';paper='#F9F4EA';red='#B93C13';white='#FFFFFF';grey='#BCCEC7';aqua='#7DD0BF'
count=Counter(i[0] for i in items)
def js(f):return json.loads(f.read_text('utf8'))
tips=js(tmp/'tips.json')
def start():
    cv.saveState()
    cv.scale(mm,mm)
def box(x,y,w,h,fill,r=0):
    cv.setFillColor(col(fill));cv.roundRect(x,210-y-h,w,h,r,fill=1,stroke=0)
def label(x,y,s,size=13,font='R',color=ink,align='left'):
    w=fm.stringWidth(s,font,size)/mm
    x-=w*dict(left=0,mid=.5,right=1)[align]
    assert x>=8 and x+w<=289 and 9<=y<=202,(s,x,y)
    cv.setFont(font,size/mm);cv.setFillColor(col(color));cv.drawString(x,210-y,s)
def para(x,y,s,w,h,sz=14,color=ink):
    rows=[];a=''
    for word in s.split():
        b=(a+' '+word).strip()
        if fm.stringWidth(b,'R',sz)>w*mm:
            rows.append(a);a=word
        else:a=b
    rows.append(a)
    dy=sz*.48
    assert (len(rows)-1)*dy<=h,(s,rows,h)
    for i,r in enumerate(rows):label(x,y+dy*i,r,sz,'R',color)
def poly(pts,color=dark,fill=None,lw=.3,closed=False):
    path=cv.beginPath()
    for i,(x,y) in enumerate(pts):(path.lineTo if i else path.moveTo)(x,210-y)
    if closed:path.close()
    cv.setLineWidth(lw);cv.setLineJoin(1);cv.setLineCap(1)
    cv.setStrokeColor(col(color));cv.setFillColor(col(fill or color))
    cv.drawPath(path,stroke=1,fill=int(bool(fill)))
def arrow(start,end,width=1.05):
    a,b=np.array(start),np.array(end)
    u=(b-a)/np.linalg.norm(b-a);v=np.array([-u[1],u[0]])
    tail=b-u*3.6*width
    for c,d in [(white,1.2),(teal,0)]:
        poly([a,tail],c,lw=width+d)
        poly([b,tail+v*1.45*width,tail-v*1.45*width],c,c,.45+d,True)
def pill(x,y,s,w=13,fill=ink,h=7,sz=12):
    box(x-w/2,y-h/2,w,h,fill,min(h/2,2))
    label(x,y+sz*.115,s,sz,'B',white,'mid')
def footer(s='РОЗА ВЕТРОВ    /    1.1.0'):
    label(14,200,s,10.5,'B',muted)
    label(283,200,'HOME WOOD STUDIO     /     '+str(cv.getPageNumber()).zfill(2),10.5,'B',muted,'right')
    cv.restoreState();cv.showPage()
def title(k,s):
    start();label(14,15,k,12,'B',teal);label(14,30,s,26,'H')
def pic(key,x,y,w,h):
    f=tmp/(key+'.jpg');src=tmp/(key+'.ppm')
    if not f.exists() or f.stat().st_mtime<src.stat().st_mtime:
        Image.open(src).save(f,quality=94,subsampling=0)
    cv.drawImage(str(f),x,210-y-h,w,h)
    if tips[key]:
        a,b=np.array(tips[key])*[w,h]+[x,y]
        arrow(a,b,1.25)
def drawshape(p,x,y,w,h,e=[],fill=gold,glue=[],full=False):
    l,d,r,t=p.bounds;m=min(w/(r-l),h/(t-d))
    def trans(xy):
        return (np.asarray(xy)-[(l+r)/2,(d+t)/2])*[m,-m]+[x+w/2,y+h/2]
    for j,ring in enumerate(rings(p)):
        poly(trans(ring),dark,white if j else fill,.18 if full else .28,True)
    for ln in e:poly(trans(ln.coords),'#A87747',lw=.11)
    for xy in glue:
        poly(trans(xy),red,lw=1.15)
    return trans
def icon(i,*args,etch=False,**kw):
    name,p,e=shapes[i]
    return drawshape(p,*args,e=e if etch else [],**kw)
def cover():
    start()
    pic('cover',130,13,152,175)
    label(16,22,'HOME WOOD STUDIO     /     МАСТЕРСКАЯ',12,'B',teal)
    drawshape(P(star(0,0,10)),16,39,22,22,fill=gold)
    label(15,84,'Роза ветров',37,'H')
    label(16,98,'Сборка из готовых деталей' if assembly else 'Деревянный домик с балконами',16,'B')
    para(16,114,'Собери дом снизу вверх. Начни с подставки и опор, а в конце добавь резные фронтоны.',107,22)
    box(15,146,110,34,pale,4)
    label(21,158,'75 деталей   /   фанера 3 мм   /   12+',14,'B')
    label(21,171,'114 × 85 × 166 мм   ·   ширина, глубина, высота',12)
    footer('ИНСТРУКЦИЯ ПО СБОРКЕ    /    ВЕРСИЯ 1.1.0')
def catalog(startid,endid,desc):
    title('ДЕТАЛИ    /    ФАНЕРА 3 ММ',desc)
    label(283,28,'Номер  ·  название  ·  количество',12,'B',teal,'right')
    for n,i in enumerate(range(startid,endid+1)):
        x=14+n%4*68;y=38+n//4*52
        box(x,y,65,49,paper,3)
        icon(i,x+7,y+3,51,32,etch=i in (1,4,13,17,18,19,20))
        pill(x+8,y+42,f'{i:02}',11)
        label(x+15,y+43.3,shapes[i][0],10.5,'B')
        label(x+63,y+43.3,'×'+str(count[i]),11,'B',teal,'right')
    if endid==23:
        para(222,151,'Если детали не хватает или она сломана, попроси взрослого помочь с заменой.' if assembly else 'Детали 90 и 91 нужны взрослому для пробы. В домик они не входят.',56,31,13)
    footer('Сравнивай детали по форме. Большие и маленькие детали показаны в разном масштабе.' if assembly else 'Здесь размер условный. Карты 1:1 находятся в конце книги.')
def intro():
    title('ПЕРЕД СБОРКОЙ','Как читать шаги')
    pic('front',171,39,106,140)
    for n,(a,b) in enumerate([
        ('Найди номер','Разложи детали по рисункам на страницах 2–3. Проверь, что их 75. Номер детали совпадает с шагом. Знак ×4 означает четыре штуки.' if assembly else 'Он одинаковый на карте, в списке и в шаге. Знак ×4 означает, что понадобятся четыре одинаковые детали.'),
        ('Сначала примерь','Слева новая деталь выделена цветом. Двигай её по стрелке. Справа показан результат для всех копий. Часть дома иногда скрыта, чтобы было видно стык.'),
        ('Посмотри, куда нанести клей','Рыжие линии показывают места склейки, как будто сквозь дерево. Сверяйся с подписью, на какую сторону или узкий край нанести клей. Если деталь застряла, остановись и позови взрослого.'),
        ('Выдержи паузу','Попроси взрослого заранее отметить на упаковке время фиксации и полного высыхания. Переходи дальше после фиксации, когда детали уже не сдвигаются.')]):
        y=45+n*38
        label(14,y,a,16,'B',red if n==2 else teal)
        para(14,y+8,b,151,21,13)
    footer('Для сборки нужны подготовленные детали, клей ПВА для дерева и салфетка.')
def glue(i):
    def ends(xs,z):return [[(x-2.5,z),(x+2.5,z)] for x in xs]
    if i==1:return []
    if i==2 or i==4:return ends([-18,18],1.4 if i==2 else 19.4)
    if i==3:return [[(x,-36),(x,-40)] for x in [-12,12]]
    if i in (5,6):return ends([-17,17],19.5)
    if i==7:return ends([-15,15],19.5)+[[(x,22),(x,72)] for x in [-27,27]]
    if i in (8,9,10,11,14,15):
        l,_,r,_=shapes[i][1].bounds
        return [[(l,0),(r,0)]]
    if i==12:return [[(s*(3*ca+j*sa),-3*sa+j*ca) for j in [-2,2]] for s in S]+[[(-1,-1),(1,-1)]]
    if i==13:return [[(-15,0),(-6,0)],[(-5,1.4),(5,1.4)],[(6,0),(15,0)]]
    if i==16:return [[(0,104),(s*13,76)] for s in S]
    if i==17:return [[(s*28.5,1),(s*28.5,77)] for s in S]
    if i==18:return [[(1.5,1),(1.5,26)]]
    if i in (19,20):
        x=31 if i==19 else -31
        return [[(x,12),(x,34)]]
    if i==21:return [[(28,108),(34,108)]]
    if i==22:return [[(27*s,147),(30*s,147)] for s in S]
    return [arc(0,108,13.4,0,360,40),arc(0,70,21,14,166,24)]
def step(i):
    start()
    a,b,c=steps[i-1]
    pill(25,22,f'{i:02}',22,teal,18,22)
    label(43,16,'ШАГ '+f'{i:02}'+'    /    '+shapes[i][0].upper()+'    ×'+str(count[i]),11.5,'B',teal)
    label(42,29,a,23,'H')
    para(15,40,b,264,8,14)
    poly([(14,52),(283,52)],grey,lw=.24)
    label(15,60,'КУДА ПОСТАВИТЬ     /    '+f'{i:02}',11,'B',teal)
    label(164,60,'ПОСЛЕ ШАГА',11,'B',teal)
    pic('a'+str(i),14,64,141,118)
    pic('b'+str(i),165,61,116,70.84)
    box(162,134,121,50,paper,3)
    j=2 if i==4 else i
    icon(j,166,139,40,35,glue=glue(i))
    pill(186,179,f'{j:02}',11,ink,6,11)
    label(211,143,'ГДЕ НУЖЕН КЛЕЙ' if i>1 else 'БЕЗ КЛЕЯ',11,'B',red)
    para(211,151,c,68,29,12.5)
    if i==12:label(15,187,'Один столбик = 3 слоя. На дом нужны 8 столбиков.',12,'B')
    footer(('Дальше можно идти после фиксации. Время смотри на упаковке клея.' if i!=23 else 'Поднимай высохший домик только за подставку.') if i>1 else 'Начни на ровном столе с хорошим освещением.')

def edgepts(pts,ox,oy,k=4):return np.array(pts)*[k,-k]+[ox,oy]
def joints():
    title('КРУПНЫЙ ПЛАН    /    02–07 И 13','Как входят шипы')
    label(18,46,'Внутри подставки',16,'B',teal)
    label(158,46,'Снаружи стены',16,'B',teal)
    def section(x,y,seat,balc=False):
        T=lambda p:edgepts(p,x,y,3)
        for s in S:
            pts=[(s*3.05,-3),(s*8,-3),(s*8,0),(s*3.05,0)]
            if balc:pts=[(s*6.05,-3),(s*11,-3),(s*11,0),(s*6.05,0)]
            poly(T(pts),dark,gold,.38,True)
        w=6 if balc else 3
        a=0 if seat else 8.8
        pts=[(-w-2,9+a),(w+2,9+a),(w+2,a),(w,a),(w,a-2.85),(-w,a-2.85),(-w,a),(-w-2,a)]
        poly(T(pts),teal,aqua,.4,True)
        if not seat:
            for s in S:poly(T([(s*w,a),(s*w,a-2.85)]),red,lw=1)
            arrow([x,y-15],[x,y+2])
        pill(x,y-3*(a+4.5),'13' if balc else '02')
    for x,k in [(42,False),(108,True),(188,False),(255,True)]:section(x,113,k,x>150)
    label(18,136,'Сбоку    /    02 в подставке 01',13,'B')
    label(158,136,'Сверху    /    13 в стене 05, 06 или 07',13,'B')
    para(18,150,'Шип — это выступ. Паз — отверстие для него. Две ровные площадки рядом с шипом должны опереться на подставку. Так же входят шипы стен в пол 04.',120,32)
    para(158,150,'Широкий шип держит балкон. На схеме дом внизу. Вдвигай балкон горизонтально, пока его прямой край не коснётся стены.',120,32)
    footer('В разрезе видно, что кончик шипа немного утоплен.')
def pillar():
    title('ПОДГОТОВКА К ШАГАМ 08–12    /    ДЕТАЛЬ 12 ×24','Склей восемь столбиков')
    para(14,43,'Для одного столбика сложи три детали 12. Совмести все углы. Широкие края должны смотреть в одну сторону.',267,12)
    def layer(x,y,gl):
        pp=np.array(post.exterior.coords)[:-1]
        T=lambda a:np.array([x,y])+np.asarray(a)@np.array([[8,0],[4.4,3.6]])
        pts=T(pp);d=np.array([0,15])
        for j in [2,3]:
            a=pts[j];b=pts[(j+1)%4]
            poly([a,b,b+d,a+d],dark,'#C18B5E',.4,True)
        poly(pts,dark,gold,.4,True)
        if gl:poly(T([(-1.5,-.7),(1.5,-.7)]),red,lw=1.35)
    for j in range(3):layer(71,155-j*38,j<2)
    for yy in (79,117,155):pill(26,yy,'12')
    for yy in (79,117):arrow([112,yy],[112,yy+28])
    for j in range(3):layer(175,116-j*15,False)
    pill(229,102,'×8',17,teal,11,16)
    para(145,147,'Нанеси тонкий слой клея между деталями. Верх оставь чистым. После фиксации проверь, что два косых бока ровные.',131,30)
    footer('Дай столбикам высохнуть по инструкции на упаковке. На террасу они встанут на шаге 12.')
def corner():
    title('КРУПНЫЙ ПЛАН    /    ОГРАДА СВЕРХУ','Примерь ограду без клея')
    para(14,43,'Разложи секции 08–11 по меткам. Проверь, что между ними входят все столбики. Только после примерки переходи к шагу 08.',266,11,13.5)
    def detail(x,y,explode):
        T=lambda xy:edgepts(np.array(xy)-[36,-28.3],x,y,3.3)
        for (i,c,u,w),r in zip(railing(),rails):
            poly1=P(r).intersection(B(18,-39,49,-10))
            if poly1.is_empty:continue
            poly(T(poly1.exterior.coords),dark,gold,.45,True)
            pill(*T(poly1.centroid.coords[0]),str(i).zfill(2),9,h=6,sz=11)
        for j in [0,1]:
            c,u,v=list(posts())[j]
            off=v[:2]*10 if explode else [0,0]
            pp=np.array(frames[j].exterior.coords)[:-1]+off
            poly(T(pp),teal,aqua,.45,True)
            if explode:
                for a,b in [(0,1),(2,3)]:poly(T(pp[[a,b]]),red,lw=1)
                arrow(T(c[:2]+v[:2]*6.3),T(c[:2]))
            pill(*T(np.mean(pp,axis=0)),'12',9,h=6,sz=11)
    detail(79,119,True)
    detail(222,119,False)
    label(18,79,'К дому',15,'B',teal)
    label(162,79,'После шага 12',15,'B',teal)
    para(155,157,'У каждого угла два столбика. Узкая сторона обращена к стене. Сзади вместо 10 стоит длинная секция 11.',125,22,13)
    footer('Единственный проход в ограде — у ступени. На примерке оставь все детали сухими.')
def roof():
    title('КРУПНЫЙ ПЛАН    /    ШАГИ 17–21','Как соединить части крыши')
    label(14,46,'Изгиб над фасадом',16,'B',teal)
    def cut(x,y,delta):
        T=lambda p:edgepts(np.array(p)-[knee,kz],x,y,2.43)
        def paint(p,f):poly(T(p),dark,f,.3,True)
        a=np.array([knee,kz]);b=np.array([31.5,75])
        top=np.array([-5.,12]); bottom=np.array([12.,-9.])
        c=a-[1.8,2.4]
        paint([b+top,b,c,c+bottom,c+bottom-[0,4],c-[0,6],b+top-[5,0]],gold)
        paint([a+top,a,b,b+top],gold)
        d=delta*np.array([.6,.8])
        paint([a+d,c+d,c+d+bottom,a+d+bottom],aqua)
        if delta:
            poly(T([c+d,c+d+bottom]),red,lw=1)
            arrow(T(a+d+bottom*.5-[1.8,2.4]),T(a+bottom*.5))
        pill(*T(a+top*.7),'17',10)
        pill(*T(a+d+bottom*.82),'18',10)
        pill(*T(b+[-4,-3]),'05',10)
    cut(44,98,10);cut(110,98,0)
    para(14,153,'Свес 18 ложится на пологий край стены. Снаружи он касается 17. Внутри остаётся маленький клин воздуха. Так задумано.',132,28,13.5)
    label(161,46,'Крылья узором к тебе',16,'B',teal)
    for x,i in [(159,19),(222,20)]:
        icon(i,x,61,54,68,etch=True)
        pill(x+27,137,str(i))
    para(161,153,'Встань лицом к стене 07. Слева будет 19, справа 20. Выемки направь от дома, прямые косые края — к 17.',120,28,13.5)
    footer('Сначала примерь оба крыла вместе. Не дави на тонкие концы.')
def end():
    title('ГОТОВО    /    ВИД СПЕРЕДИ И СБОКУ','Проверь свой домик')
    pic('front',11,35,112,148);pic('side',119,35,112,148)
    for k,s in enumerate(['Колесо видно целиком.','Крыша ровная с двух сторон.','На каждом балконе пять арок.','Ограда открыта только у входа.']):
        y=54+k*32
        box(236,y-4,3,3,teal)
        para(244,y,s,39,21,13)
    footer('Домик готов, когда клей полностью высох. Для переноски держи его снизу двумя руками.')

def adult():
    title('ТОЛЬКО ДЛЯ ВЗРОСЛОГО    /    ДО НАЧАЛА СБОРКИ','Материал и подготовка')
    for j,(t,s) in enumerate([
        ('Передайте раскрой специалисту','Это проект макета для плоской берёзовой фанеры 3 мм. Специалист проверяет пригодность листа, его фактическую толщину и качество кромок. Работу на станке и зачистку выполняет только взрослый.'),
        ('Закажите пробу 00 отдельно','Номинал пазов 6,1 × 3,1 и 12,1 × 3,1 мм. Оба шипа детали 91 должны войти в 90 без усилия и заметного качания. Длина пластины 90 — 50 мм.'),
        ('Проверьте угол ограды','До полного раскроя проверьте секции 09, 10 и стопку из трёх 12 из пробы 00 по меткам детали 04 на карте 03. Грани должны сходиться без щели. Если проба не прошла, отложите весь комплект до коррекции размеров мастером.'),
        ('Выберите один вариант листа','SVG CUT-ENGRAVE содержит контуры CUT и синие линии ENGRAVE для рисунка и меток. Файлы CUT в SVG и DXF содержат только контуры. Без гравировки перенесите метки на 04 и 13 с карт карандашом.'),
        ('Сохраните номинальные размеры','В файлах нет поправки на ширину реза. Специалист учитывает её один раз по результату пробы. Толщина влияет и на высоту столбиков, и на стык скатов. При другом листе требуется перепроверка геометрии.'),
        ('Подготовьте комплект для ребёнка','Сверьте 75 деталей с картами. Проверьте тонкие спицы и арки, уберите занозы. Подпишите номера карандашом на обороте. Выберите ПВА для дерева, подходящий по возрасту, и объясните время выдержки.')]):
        x=14+(j//3)*138;y=45+(j%3)*49
        label(x,y,t,15,'B',teal)
        para(x,y+8,s,130,33,12.6)
    footer('Для сверки карт печатайте на A4 в альбомной ориентации, 100 %, без подгонки.')
def samples():
    title('ТОЛЬКО ДЛЯ ВЗРОСЛОГО    /    ПРОБА 00','Проверьте оба шипа')
    para(14,43,'Слева карта пробы 1:1. Справа два положения одной и той же детали 91. Вставьте её в 90 под прямым углом сначала одной стороной, затем другой.',269,14)
    label(15,76,'Проба   /   90 × 55 мм',15,'B')
    mapsh(js(out/'sample.json')['sheets'][0],15,81,90,55)
    ruler(24,151)
    for z,flip in [(166,False),(245,True)]:
        i=91
        p=shapes[91][1]
        if flip:p=scale(p,1,-1)
        drawshape(p,z-28,63,56,52,fill=aqua)
        pill(z,90,'91')
        h=16 if flip else 8
        box(z-31,137,31-h,8,gold)
        box(z+h,137,31-h,8,gold)
        arrow([z,118],[z,141])
        label(z,156,'90    /    '+('12,1' if flip else '6,1')+' × 3,1 мм',13,'B',teal,'mid')
    label(15,177,'Высота шипов 2,85 мм. В конце хода плечики лежат на пластине, а шип не выступает снизу.',13)
    footer('Пластина 90 и шипы 91 по 1 шт. из той же фанеры 3 мм. Не вклеивайте их в макет.')
def ruler(x,y):
    poly([(x,y-2),(x,y),(x+50,y),(x+50,y-2)],ink,lw=.35)
    label(x+25,y-1,'50 мм',10.5,'B',teal,'mid')
def mapsh(sheet,x,y,w,h):
    poly([(x,y),(x+w,y),(x+w,y+h),(x,y+h)],grey,lw=.22,closed=True)
    for obj in sheet['placements']:
        i=int(obj['partId'][:2]);l=x+obj['x'];t=y+obj['y'];a=obj['width'];b=obj['height']
        T=icon(i,l,t,a,b,etch=True,fill='#F9E9CF',full=True)
        xy=T(shapes[i][1].centroid.coords[0])
        if i==4:xy=[l+a/2,t+b/2]
        if i==13:xy=[l+a/2,t+b*.45]
        if i==12:
            if obj['partId']=='12.1':
                if w>100:pill(x+229,y+7,'12    ×24',23,h=6,sz=11)
                else:pill(x+53,y+39,'12    ×3',19,h=6,sz=11)
            continue
        pill(*xy,f'{i:02}',6.2,ink,4.7,10)
def maps():
    for k,s in enumerate(js(out/'layout.json')['sheets']):
        start()
        label(14,13,'КАРТА  0'+str(k+1)+'    /    1:1    /    269 × 180 мм    /    '+str(len(s['placements']))+' шт.',12,'B')
        ruler(230,13)
        mapsh(s,14,15,269,180)
        footer('Лицевая сторона сверху. Номера на карте не входят в контуры.')
cover()
catalog(1,12,'Подставка, стены и ограда')
catalog(13,23,'Балконы, крыша и фронтоны')
intro()
joints()
for i in range(1,24):
    if i==8:pillar();corner()
    if i==17:roof()
    step(i)
end()
if not assembly:adult();samples();maps()
cv.save()
