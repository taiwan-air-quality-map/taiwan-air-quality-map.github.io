import numpy as np
import urllib.request, json
import eccodes as ec
B='https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Model/M-A0064-'
S={'淡水':(25.172,121.424),'101':(25.0337,121.5645),'基隆':(25.1325,121.7345),'橫山':(25.03,121.205),'新竹縣府':(24.839,121.013),'六福村':(24.8217,121.1813),'水湳':(24.184,120.652),'麗寶':(24.3237,120.6975),
 '水社':(23.865,120.9115),'伊達邵':(23.8497,120.931),'斗六':(23.71,120.54),'劍湖山':(23.619,120.577),'夢時代':(22.595,120.306),'義大':(22.7295,120.4085),'宜蘭':(24.744,121.754),'羅東':(24.679,121.769),'花蓮':(23.9735,121.613),'台東':(22.7555,121.1625),'金門':(24.43,118.32)}
out={}; idx=None
for h in ('006','012','018'):
    b=urllib.request.urlopen(B+h+'.grb2',timeout=300).read(); open('t.grb2','wb').write(b)
    with open('t.grb2','rb') as f:
        while True:
            g=ec.codes_grib_new_from_file(f)
            if g is None: break
            k=lambda n:ec.codes_get(g,n)
            sn,lv=k('shortName'),k('level')
            if sn in('10u','10v') or (sn in('u','v','gh') and lv in (1000,925,850)) or sn=='sp':
                out.setdefault('valid',{})[h]=f"{k('validityDate')} {k('validityTime')}"; out['rel']=k('uvRelativeToGrid')
                if idx is None:
                    la,lo=ec.codes_get_array(g,'latitudes'),ec.codes_get_array(g,'longitudes')
                    idx={s:int(np.argmin((la-p[0])**2+((lo-p[1])*np.cos(np.radians(24)))**2)) for s,p in S.items()}
                v=ec.codes_get_values(g)
                for s,i in idx.items(): out.setdefault(s,{}).setdefault(h,{})[sn+(str(lv) if sn in('u','v','gh') else '')]=round(float(v[i]),2)
            ec.codes_release(g)
json.dump(out,open('out/wrf.json','w'),ensure_ascii=False)
