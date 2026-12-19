# Independent oracle: Python Decimal + separate uppercase algorithm. Fictional data only.
import json,random,sys
from decimal import Decimal as D, ROUND_HALF_UP
Q=D('0.01')
def r2(x):return x.quantize(Q,rounding=ROUND_HALF_UP)
DIG='零壹贰叁肆伍陆柒捌玖';U4=['','拾','佰','仟'];BIG=['','万','亿']
def upper(amount):
    cents=int((amount*100).to_integral_value())
    yuan,j,f=cents//100,cents//10%10,cents%10
    if yuan==0: s='零元'
    else:
        parts=[];g=yuan;i=0
        while g: parts.append(g%10000);g//=10000
        s='';need_zero=False
        for idx in range(len(parts)-1,-1,-1):
            v=parts[idx]
            if v==0: need_zero=bool(s);continue
            if s and (need_zero or v<1000): s+='零'
            ds=str(v).rjust(4,'0') if s else str(v);txt='';z=False
            for k,ch in enumerate(ds):
                n=int(ch);pos=len(ds)-1-k
                if n==0:
                    z=bool(txt);continue
                if z: txt+='零';z=False
                txt+=DIG[n]+U4[pos]
            s+=txt+BIG[idx];need_zero=False
        s+='元'
    if j==0 and f==0: return s+'整'
    if j: s+=DIG[j]+'角'
    elif yuan: s+='零'
    if f: s+=DIG[f]+'分'
    return s
def calc(doc):
    prices={p['material']:p for p in doc['prices']}
    s=D(0)
    for it in doc['items']:
        p=prices[it['material']];price=D(it['price']);qty=D(it['qty'])
        amt=r2(D(it['width'])*D(it['height'])*qty*price) if p['unit']=='㎡' else r2(qty*price)
        s+=amt
    rate=D(doc['taxRate'])
    if doc['taxMode']=='exclusive': tax=r2(s*rate/100);net=s
    else: tax=r2(s*rate/(100+rate));net=s-tax
    tot=net+tax
    return {'net':str(r2(net)),'tax':str(r2(tax)),'total':str(r2(tot)),'upper':upper(tot)}
def rnd(rng,maxint,dec):
    v=D(rng.randint(1,maxint*10**dec))/D(10**dec);return format(v.normalize(),'f')
def gen(rng,i):
    mats=[('喷绘布',' ㎡'),('KT板','㎡'),('桁架','件'),('地贴','㎡'),('灯箱','件'),('易拉宝','件'),('雪弗板','㎡'),('铁艺展架','件')]
    rng.shuffle(mats);n=rng.randint(2,6)
    prices=[{'material':m.strip(),'unit':u.strip(),'price':format(D(rng.randint(0,500000))/100,'f')} for m,u in mats[:n]]
    pts=[];items=[]
    for k in range(rng.randint(1,15)):
        p=rng.choice(prices);row={'id':'P%02d'%k,'material':p['material'],'width':'','height':'','qty':str(rng.randint(1,40))}
        if p['unit']=='㎡': row['width']=rnd(rng,12,rng.choice([0,1,2,3]));row['height']=rnd(rng,6,rng.choice([0,1,2,3]))
        pts.append(row);items.append({'pointId':row['id'],'material':p['material'],'unit':p['unit'],'width':row['width'],'height':row['height'],'qty':row['qty'],'price':p['price'],'claimedAmount':''})
    doc={'name':'虚构随机案 %d'%i,'taxMode':rng.choice(['exclusive','inclusive']),'taxRate':rng.choice(['0','1','3','6','9','13','6.5']),'prices':prices,'points':pts,'items':items,'claimedTax':'','claimedTotal':'','claimedUpper':''}
    return doc
if __name__=='__main__':
    mode=sys.argv[1]
    if mode=='gen':
        rng=random.Random(int(sys.argv[2]));docs=[]
        for i in range(int(sys.argv[3])):
            d=gen(rng,i);o=calc(d)
            for it in d['items']:
                pass
            d['_expect']=o;docs.append(d)
        json.dump(docs,sys.stdout,ensure_ascii=False)
    elif mode=='upper':
        rng=random.Random(7);vals=[0,1,5,10,11,19,20,100,101,110,1000,1001,1010,1100,10000,10001,10010,10100,100000,100100,101000,110000,1000000,1001000,1010000,10000000,10000001,100000000,100000001,100010000,101000000,110000010,999999999999.99,0.05,0.5,0.55,10.05,10.5,1000.06,100000000.05,2369.1,2235]
        vals=[D(str(v)) for v in vals]+[D(rng.randint(0,99999999999999))/100 for _ in range(20000)]
        json.dump([[format(r2(v),'f'),upper(r2(v))] for v in vals],sys.stdout,ensure_ascii=False)

# ---- Added for r2: legal equivalent forms, generated independently from the JS code ----
def legal_variants(amount):
    """Equivalent spellings of the same amount that the tool accepts silently (variants modelled on 会计基础工作规范第五十二条; used only to test amount equality, not as a compliance judgement for any quote format)."""
    base=upper(amount)                      # oracle canonical: no 整 after 角
    cents=int((amount*100).to_integral_value());yuan,j,f=cents//100,cents//10%10,cents%10
    out={base}
    if j and not f: out|={v+'整' for v in out}                       # 角后写或不写整
    if yuan and yuan%10==0 and j: out|={v.replace('元','元零',1) for v in out}   # 元位为0、角不为0时可写零
    # 万位为0且千位不为0（如107000）：可在万后写零
    w=yuan//10000%10000; low=yuan%10000
    if yuan>=10000 and w%10==0 and low>=1000: out|={v.replace('万','万零',1) for v in out if '万零' not in v}
    out|={'人民币'+v for v in list(out)}
    return sorted(out)
if __name__=='__main__' and sys.argv[1]=='variants':
    rng=random.Random(11);vals=[D('1680.32'),D('107000.53'),D('16409.02'),D('2369.10'),D('3850.77'),D('100000.50'),D('0.50')]+[D(rng.randint(0,99999999999999))/100 for _ in range(20000)]
    # bias toward the interesting shapes
    vals+=[D(rng.randint(1,9999)*10)+D(rng.randint(1,9))/10 for _ in range(3000)]+[D(rng.randint(1,99)*10000+rng.randint(1,9)*1000)+D(rng.randint(0,99))/100 for _ in range(3000)]
    json.dump([[format(r2(v),'f'),legal_variants(r2(v))] for v in vals],sys.stdout,ensure_ascii=False)
