import urllib.request, os, json
import eccodes as ec
B='https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Model/'
log=[]
for ds in ('M-A0064','M-A0061'):
    for h in ('000','024','030'):
        u=f'{B}{ds}-{h}.grb2'
        try:
            r=urllib.request.urlopen(u,timeout=120); lm=r.headers.get('Last-Modified'); b=r.read(); log.append(f'{u} {len(b)} {lm}')
        except Exception as e:
            log.append(f'{u} FAIL {e}'); continue
        open('t.grb2','wb').write(b)
        with open('t.grb2','rb') as f:
            while True:
                g=ec.codes_grib_new_from_file(f)
                if g is None: break
                k=lambda n:ec.codes_get(g,n)
                if h=='000' or k('shortName') in ('u','v','10u','10v'):
                    log.append(' '.join(str(k(n)) for n in ('shortName','name','typeOfLevel','level','dataDate','dataTime','stepRange','gridType','Nx','Ny','uvRelativeToGrid')))
                ec.codes_release(g)
open('out/wrf.txt','w').write('\n'.join(log)); print('\n'.join(log))
