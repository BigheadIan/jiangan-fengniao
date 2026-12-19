// Shared fictional reproduction cases for #27 (no real quotes). Each case: doc mutator + expectation of a CORRECT tool.
const clean=require('../fixtures/clean.json');
const one=(cents,upper)=>({name:'虚构单行',taxMode:'exclusive',taxRate:'0',claimedTax:'0.00',claimedTotal:(Number(cents)/100).toFixed(2),claimedUpper:upper,prices:[{material:'展板',unit:'件',price:(Number(cents)/100).toFixed(2)}],points:[{id:'Z01',material:'展板',width:'',height:'',qty:'1'}],items:[{pointId:'Z01',material:'展板',unit:'件',width:'',height:'',qty:'1',price:(Number(cents)/100).toFixed(2),claimedAmount:(Number(cents)/100).toFixed(2)}]});
const C=()=>structuredClone(clean);
module.exports=[
 // group, id, build doc, expectation for a correct tool: {codes:[must include], absent:[must not include], totals:true/false}
 ['格式','F1 原填合计千分位 2,369.10（金额正确）',()=>{const d=C();d.claimedTotal='2,369.10';return d;},{absent:['GRAND_TOTAL','INVALID'],totals:true}],
 ['格式','F2 原填合计 ¥2369.10（金额正确）',()=>{const d=C();d.claimedTotal='¥2369.10';return d;},{absent:['GRAND_TOTAL','INVALID'],totals:true}],
 ['格式','F3 行金额写 810元（金额正确）',()=>{const d=C();d.items[0].claimedAmount='810元';return d;},{absent:['LINE_TOTAL','INVALID'],totals:true}],
 ['格式','F4 税点写 6%',()=>{const d=C();d.taxRate='6%';return d;},{absent:['INVALID','TAX_TOTAL'],totals:true}],
 ['格式','F5 宽度写全角 ６',()=>{const d=C();d.items[0].width='６';return d;},{absent:['INVALID','POINT_WIDTH'],totals:true}],
 ['格式','F6 千分位位置错 23,69.10 不得变成有效值',()=>{const d=C();d.claimedTotal='23,69.10';return d;},{codes:['CLAIM_FORMAT'],absent:['GRAND_TOTAL'],totals:true}],
 ['格式','F7 欧式 2.369,10 不得变成有效值',()=>{const d=C();d.claimedTotal='2.369,10';return d;},{codes:['CLAIM_FORMAT'],totals:true}],
 ['格式','F8 数量写 5个',()=>{const d=C();d.items[2].qty='5个';return d;},{absent:['INVALID'],totals:true}],
 ['格式','F9 数量写 5㎡（单位与字段不符）须拒绝',()=>{const d=C();d.items[2].qty='5㎡';return d;},{codes:['INVALID'],totals:false}],
 ['格式','F10 负数宽度须拒绝',()=>{const d=C();d.items[0].width='-6';return d;},{codes:['INVALID'],totals:false}],
 ['遮蔽','M1 大写错 + 原填合计写 2,369.10：大写错仍须报出',()=>{const d=C();d.claimedUpper='贰仟叁佰陆拾玖元整';d.claimedTotal='2,369.10';return d;},{codes:['UPPER'],totals:true}],
 ['遮蔽','M2 大写错 + 行金额写 abc：大写错仍须报出',()=>{const d=C();d.claimedUpper='贰仟叁佰陆拾玖元整';d.items[0].claimedAmount='abc';return d;},{codes:['UPPER','CLAIM_FORMAT'],totals:true}],
 ['遮蔽','M3 税额错 + 行原填金额留空（DEMO要求原填）',()=>{const d=C();d.claimedTax='130.00';d.items[1].claimedAmount='';return d;},{codes:['TAX_TOTAL'],totals:true}],
 ['大写','U1 2369.10 写“壹角整”（与“壹角”同额）',()=>{const d=C();d.claimedUpper='贰仟叁佰陆拾玖元壹角整';return d;},{absent:['UPPER','UPPER_STYLE'],totals:true}],
 ['大写','U2 1680.32 写“元零叁角贰分”（元位为0可写零）',()=>one(168032n,'壹仟陆佰捌拾元零叁角贰分'),{absent:['UPPER','UPPER_STYLE'],totals:true}],
 ['大写','U3 107000.53 写“壹拾万零柒仟元伍角叁分”',()=>one(10700053n,'壹拾万零柒仟元伍角叁分'),{absent:['UPPER','UPPER_STYLE'],totals:true}],
 ['大写','U4 107000.53 写“壹拾万柒仟元零伍角叁分”',()=>one(10700053n,'壹拾万柒仟元零伍角叁分'),{absent:['UPPER','UPPER_STYLE'],totals:true}],
 ['大写','U5 人民币贰仟叁佰陆拾玖圆壹角正',()=>{const d=C();d.claimedUpper='人民币贰仟叁佰陆拾玖圆壹角正';return d;},{absent:['UPPER','UPPER_STYLE'],totals:true}],
 ['大写','U6 2369.00 写“贰仟叁佰陆拾玖元”（未写“整”，金额相同）：不报差异，只附写法参考',()=>one(236900n,'贰仟叁佰陆拾玖元'),{absent:['UPPER','UPPER_STYLE'],note:'写法参考',totals:true}],
 ['大写','U7 差一分：2369.10 写成 贰仟叁佰陆拾玖元壹角壹分',()=>{const d=C();d.claimedUpper='贰仟叁佰陆拾玖元壹角壹分';return d;},{codes:['UPPER'],totals:true}],
 ['大写','U8 用小写数字 二千三百六十九元一角 须提示',()=>{const d=C();d.claimedUpper='二千三百六十九元一角';return d;},{codes:['UPPER'],totals:true}],
 ['大写','U9 16409.02 写“壹万陆仟肆佰零玖元贰分”（元后未写零，金额相同）：不报差异，只附写法参考',()=>one(1640902n,'壹万陆仟肆佰零玖元贰分'),{absent:['UPPER','UPPER_STYLE'],note:'写法参考',totals:true}],
 ['税点','T1 未设约定税点：须明说不能核验税点',()=>{const d=C();delete d.referenceTaxRate;return d;},{taxCheck:'unset',totals:true}],
 ['税点','T2 约定6%，报价改3%且税额/合计/大写一致改',()=>{const d=C();d.referenceTaxRate='6';d.taxRate='3';d.claimedTax='67.05';d.claimedTotal='2302.05';d.claimedUpper='贰仟叁佰零贰元零伍分';return d;},{codes:['TAX_RATE'],totals:true}],
 ['税点','T3 约定6%，报价6%，正确',()=>{const d=C();d.referenceTaxRate='6';return d;},{absent:['TAX_RATE'],taxCheck:'match',totals:true}],
 ['税点','T4 约定税点写 6% 也可识别',()=>{const d=C();d.referenceTaxRate='6%';return d;},{absent:['TAX_RATE'],taxCheck:'match',totals:true}],
];
// Cases reported from the user's own local check against the live r1 app (fictional data).
const userA=()=>({name:'本机复现A',taxMode:'exclusive',taxRate:'0',claimedTax:'',claimedTotal:'',claimedUpper:'陆元伍角整',prices:[{material:'虚构物料',unit:'㎡',price:'6.50'}],points:[{id:'P01',material:'虚构物料',width:'1',height:'1',qty:'1'}],items:[{pointId:'P01',material:'虚构物料',unit:'㎡',width:'1',height:'1',qty:'1',price:'6.50',claimedAmount:''}]});
const userB=(tax)=>({name:'本机复现B',taxMode:'exclusive',taxRate:'6',claimedTax:tax,claimedTotal:'100',claimedUpper:'壹元整',prices:[{material:'虚构物料',unit:'㎡',price:'100'}],points:[{id:'P01',material:'虚构物料',width:'1',height:'1',qty:'1'}],items:[{pointId:'P01',material:'虚构物料',unit:'㎡',width:'1',height:'1',qty:'1',price:'110',claimedAmount:''}]});
module.exports.push(
 ['本机','H1 6.50 原填大写“陆元伍角整”：同一金额，不得报金额不一致',userA,{absent:['UPPER'],totals:true,appOnly:true}],
 ['本机','H2 单价110、原填税额“￥6.00”、合计100、大写壹元整：单价/税额/合计/大写均须报出',()=>userB('￥6.00'),{codes:['PRICE','TAX_TOTAL','GRAND_TOTAL','UPPER'],absent:['INVALID','CLAIM_FORMAT'],totals:true,appOnly:true}],
 ['本机','H3 同上但税额改纯数字6.00：结果与H2相同',()=>userB('6.00'),{codes:['PRICE','TAX_TOTAL','GRAND_TOTAL','UPPER'],totals:true,appOnly:true}],
 ['本机','H4 同上但税额写“￥6.0.0”：须标出该格且不遮蔽合计/大写/单价',()=>userB('￥6.0.0'),{codes:['CLAIM_FORMAT','PRICE','GRAND_TOTAL','UPPER'],absent:['TAX_TOTAL'],totals:true,appOnly:true}],
);
