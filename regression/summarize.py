import json
for v in ['r1-app','r1-demo','r2-app','r2-demo']:
    d=json.load(open(f'../evidence/full-{v}.json',encoding='utf-8'))
    A,B,C,Dm,E=d['A_totals'],d['B_upper'],d['C_formats'],d['D_missing'],d['E_fiveErrors']
    print(f"== {v}: A totals {A['pass']}/{A['docs']} (excl {A['exclusive']}/incl {A['inclusive']}) flaggedClean={A['cleanButFlagged']} fail={A['failCount']}")
    print(f"   B canonical {B['canonicalAccepted']}/{B['canonicalCases']} legalVariants {B['legalVariantAccepted']}/{B['legalVariantForms']} diffAmountWronglyAccepted {B['differentAmountWronglyAccepted']}/{B['differentAmountChecks']} roundtrip {B['variantParseRoundTrip']}")
    print(f"   C formats {C['pass']}/{C['cases']} fails:",[(x['input'],x['got']) for x in C['fail']])
    print(f"   D missing {Dm['allDeletedFound']}/{Dm['trials']}")
    for k,x in E.items():print('   E',k,x['passRateAtLeast4'],x['foundDistribution'])
    if A['failCount']:print('   Afail',A['failures'][:2])
    if B['legalVariantRejectedSamples'] and v.startswith('r2'):print('   Bvar',B['legalVariantRejectedSamples'][:3])
