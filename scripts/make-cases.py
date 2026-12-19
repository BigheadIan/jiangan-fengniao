from pathlib import Path
from decimal import Decimal as D,ROUND_HALF_UP
import json,copy
r=Path(__file__).resolve().parents[1]
rows=[dict(pointId='P01',material='展区地毯',unit='㎡',width='3.125',height='1.6',qty='2',price='29.80'),dict(pointId='P02',material='木质画架',unit='件',width='',height='',qty='4',price='67.35'),dict(pointId='P03',material='灯带展板',unit='㎡',width='1.375',height='2.4',qty='3',price='18.55'),dict(pointId='P04',material='桌面标识',unit='件',width='',height='',qty='6',price='12.08')]
round2=lambda n:n.quantize(D('.01'),rounding=ROUND_HALF_UP)
oracle=[]
for x in rows:
 area=D(x['width'])*D(x['height']) if x['unit']=='㎡' else D(1)
 raw=area*D(x['qty'])*D(x['price']);x['claimedAmount']=str(round2(raw));oracle.append(dict(pointId=x['pointId'],area=str(area),raw=str(raw),rounded=x['claimedAmount']))
net=sum(D(x['claimedAmount']) for x in rows);tax=round2(net*D('.09'));total=net+tax
assert str(total)=='897.65'
q=dict(name='冬日纸艺展 · 全新虚构案例 C-027',taxMode='exclusive',taxRate='9',claimedTax=str(tax),claimedTotal=str(total),claimedUpper='捌佰玖拾柒元陆角伍分',prices=[{k:x[k] for k in ['material','unit','price']} for x in rows],points=[dict(id=x['pointId'],**{k:x[k] for k in ['material','width','height','qty']}) for x in rows],items=rows)
(r/'cases/case-c-checked.json').write_text(json.dumps(dict(format='saig27-quote',schemaVersion=1,quote=q),ensure_ascii=False,indent=2))
fresh=copy.deepcopy(q)
for x in fresh['items']:x['claimedAmount']=''
for k in ['claimedTax','claimedTotal','claimedUpper']:fresh[k]=''
(r/'cases/case-c-new.json').write_text(json.dumps(dict(format='saig27-quote',schemaVersion=1,quote=fresh),ensure_ascii=False,indent=2))
expected={'method':'Python Decimal ROUND_HALF_UP, independent of JS engine; uppercase strings authored separately','lines':oracle,'exclusive':dict(net=str(net),tax=str(tax),total=str(total),upper=q['claimedUpper']),'inclusive':dict(net=str(net-round2(net*D('.09')/D('1.09'))),tax=str(round2(net*D('.09')/D('1.09'))),total=str(net),upper='捌佰贰拾叁元伍角叁分')}
(r/'evidence/case-c-oracle.json').write_text(json.dumps(expected,ensure_ascii=False,indent=2));print(json.dumps(expected,ensure_ascii=False,indent=2))
