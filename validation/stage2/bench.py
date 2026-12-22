"""Generate paired Parquet, then benchmark DataFusion's Rust engine via its Python binding."""
import json, os, sys, time, resource, subprocess, tempfile
from pathlib import Path
import numpy as np

SIZE = (1_000_000,)
def columns(start,stop):
    i=np.arange(start,stop,dtype=np.int64)
    rnd=np.random.default_rng(20261221+start)
    ms=rnd.integers(120,9500,len(i))
    tokens=rnd.integers(180,5000,len(i))
    grade=rnd.integers(0,100,len(i))
    return dict(pair_id=i.repeat(2),arm=np.tile(np.array([0,1],dtype=np.int8),len(i)),
        dataset=(i%17).astype('int16').repeat(2),
        ms=np.column_stack([ms,ms-rnd.integers(-150,120,len(i))]).ravel(),
        tokens=np.column_stack([tokens,tokens-rnd.integers(-50,170,len(i))]).ravel(),
        correct=np.column_stack([grade<76,(grade+3)%100<82]).astype('int8').ravel())

def generate(d,n):
    import pyarrow as pa, pyarrow.parquet as pq
    begin=time.perf_counter()
    blocks=[]
    for j,start in enumerate(range(0,n//2,125000)):
        data=columns(start,min(start+125000,n//2))
        pq.write_table(pa.table(data),d/f'{j}.parquet',compression='zstd',row_group_size=64000)
        blocks.append(data)
    elapsed=time.perf_counter()-begin
    a={k:np.concatenate([b[k] for b in blocks]) for k in blocks[0]}
    grouped=[];quant=[];paired=[]
    for ds in range(17):
        for arm in range(2):
            mask=(a['dataset']==ds)&(a['arm']==arm)
            v=np.sort(a['ms'][mask]); cnt=len(v)
            grouped.append([ds,arm,cnt,int(a['correct'][mask].sum()),int(a['tokens'][mask].sum()),int(v.sum())])
            quant.append([ds,arm,int(v[(cnt-1)//2]),int(v[(95*cnt-1)//100])])
        ix=np.flatnonzero((a['dataset']==ds)&(a['arm']==0))
        paired.append([ds,len(ix),int((a['tokens'][ix]-a['tokens'][ix+1]).sum()),
                       int((a['correct'][ix+1]-a['correct'][ix]).sum())])
    return dict(expected=[grouped,paired,quant],write_s=round(elapsed,3),bytes=sum(f.stat().st_size for f in d.glob('*.parquet')))

SQL={
'group':'''SELECT dataset, arm, count(*) AS n, sum(correct) AS ok, sum(tokens) AS tok, sum(ms) AS elapsed
FROM trials GROUP BY dataset,arm ORDER BY dataset,arm''',
'pair':'''SELECT a.dataset, count(*) AS n, sum(a.tokens-b.tokens) AS saved,
sum(cast(b.correct as bigint)-cast(a.correct as bigint)) AS gained
FROM trials a JOIN trials b ON a.pair_id=b.pair_id AND a.dataset=b.dataset
WHERE a.arm=0 AND b.arm=1 GROUP BY a.dataset ORDER BY a.dataset''',
'p50_p95':'''WITH ranked AS (
 SELECT dataset,arm,ms,row_number() OVER (PARTITION BY dataset,arm ORDER BY ms) AS pos,
 count(*) OVER (PARTITION BY dataset,arm) AS n FROM trials)
SELECT dataset,arm,min(CASE WHEN 2*pos>=n THEN ms END) AS p50,
 min(CASE WHEN 100*pos>=95*n THEN ms END) AS p95
FROM ranked GROUP BY dataset,arm ORDER BY dataset,arm'''}

def run(d,kind):
    import datafusion as df
    ctx=df.SessionContext(df.SessionConfig().with_target_partitions(4))
    ctx.register_parquet('trials',str(d))
    base=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    times=[]
    for i in range(4):
        t=time.perf_counter()
        out=ctx.sql(SQL[kind]).collect()
        times.append(round(1000*(time.perf_counter()-t),2))
        rows=[list(row.values()) for batch in out for row in batch.to_pylist()]
        if i==0: first=rows
        assert rows==first
    print(json.dumps(dict(version=df.__version__,first_ms=times[0],repeats_ms=times[1:],
        median_ms=sorted(times[1:])[1],initial_peak_mib=round(base/1024,1),
        process_peak_mib=round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/1024,1),rows=first)))

if __name__=='__main__':
    if len(sys.argv)>1:
        run(Path(sys.argv[1]),sys.argv[2])
    else:
        results={}
        for n in SIZE:
            with tempfile.TemporaryDirectory() as name:
                info=generate(Path(name),n)
                expected=info.pop('expected')
                for k,kind in enumerate(SQL):
                    r=json.loads(subprocess.check_output([sys.executable,__file__,name,kind]))
                    assert r['rows']==expected[k],(kind,r['rows'][:2],expected[k][:2])
                    print(n,kind,r['first_ms'],r['median_ms'],r['process_peak_mib'],'verified',flush=True)
                    info[k]=r
                results[n]=info
                Path('results/bench.json').write_text(json.dumps(results,indent=2))
