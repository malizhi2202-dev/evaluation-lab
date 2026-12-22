use super::*;
use datafusion::{
    arrow::{
        array::{Array, ArrayRef, Float64Array, Int32Array, Int64Array},
        record_batch::RecordBatch,
    },
    parquet::arrow::ArrowWriter,
    prelude::SessionContext,
};
const METRICS: [&str; 20] = [
    "refusal",
    "judge_ms",
    "memory_pass",
    "tool_ok",
    "citation",
    "judged",
    "faithfulness",
    "judge_tokens",
    "ms",
    "search_ms",
    "model_ms",
    "recall",
    "precision",
    "mrr",
    "ndcg",
    "correct",
    "tokens",
    "input_tokens",
    "output_tokens",
    "turns",
];
fn stats(values: &mut [f64]) -> Value {
    if values.is_empty() {
        return Value::Null;
    }
    values.sort_by(f64::total_cmp);
    let n = values.len();
    let sum = values.iter().sum::<f64>();
    json!({"count":n,"mean":sum/n as f64,"sum":sum,"p50":values[(n-1)/2],"p95":values[(95*n-1)/100],"p99":values[(99*n-1)/100]})
}
pub async fn analyze(s: &App, t: i64, metric: &str) -> Result<Value> {
    let rows=sqlx::query("SELECT seq,pos,rep,arm,body-'hits'-'prompt'-'gold'-'answer' as data FROM trials WHERE run=$1 ORDER BY seq,pos,rep,arm").bind(t).fetch_all(&s.db).await?;
    ensure!(
        !rows.is_empty() && rows.len() % 2 == 0,
        "没有完整的对照结果"
    );
    let mut clusters = std::collections::BTreeMap::<i32, (f64, usize)>::new();
    for pair in rows.chunks_exact(2) {
        let a: Value = pair[0].get("data");
        let b: Value = pair[1].get("data");
        if let (Some(x), Some(y)) = (a[metric].as_f64(), b[metric].as_f64()) {
            let entry = clusters.entry(pair[0].get("seq")).or_default();
            entry.0 += y - x;
            entry.1 += 1;
        }
    }
    let interval = bootstrap(&clusters.into_values().collect::<Vec<_>>());
    let mut cols: Vec<(&str, ArrayRef)> = vec![];
    for k in ["seq", "pos", "rep", "arm"] {
        cols.push((
            k,
            Arc::new(Int32Array::from_iter_values(
                rows.iter().map(|r| r.get::<i32, _>(k)),
            )),
        ))
    }
    let vals = rows
        .iter()
        .map(|r| r.get::<Value, _>("data"))
        .collect::<Vec<_>>();
    let ok = vals
        .chunks_exact(2)
        .map(|p| p.iter().all(|x| x["ms"].is_number()))
        .collect::<Vec<_>>();
    cols.push((
        "paired",
        Arc::new(Int32Array::from_iter_values(
            ok.iter().flat_map(|x| [i32::from(*x); 2]),
        )),
    ));
    let mut arms = [json!({}), json!({})];
    for key in METRICS {
        cols.push((
            key,
            Arc::new(Float64Array::from_iter(
                vals.iter().map(|r| r[key].as_f64()),
            )),
        ));
        for (i, arm) in arms.iter_mut().enumerate() {
            let mut numbers = vals
                .iter()
                .skip(i)
                .step_by(2)
                .enumerate()
                .filter(|(j, _)| ok[*j])
                .filter_map(|(_, r)| r[key].as_f64())
                .collect::<Vec<_>>();
            arm[key] = stats(&mut numbers);
        }
    }
    let batch = RecordBatch::try_from_iter(cols)?;
    let mut out = vec![];
    let mut writer = ArrowWriter::try_new(&mut out, batch.schema(), None)?;
    writer.write(&batch)?;
    writer.close()?;
    let ctx = SessionContext::new();
    ctx.register_batch("trials", batch)?;
    let counts=ctx.sql("SELECT arm, count(*) AS attempts, count(ms) AS successes, sum(paired) AS matched FROM trials GROUP BY arm ORDER BY arm").await?.collect().await?;
    let mut total = 0;
    for b in counts {
        for j in 0..b.num_rows() {
            let i = b
                .column(0)
                .as_any()
                .downcast_ref::<Int32Array>()
                .context("分组类型异常")?
                .value(j) as usize;
            for (n, k) in ["attempts", "successes", "matched"].iter().enumerate() {
                let v = b
                    .column(n + 1)
                    .as_any()
                    .downcast_ref::<Int64Array>()
                    .context("统计类型异常")?
                    .value(j);
                arms[i][*k] = json!(v);
            }
            total += 1;
        }
    }
    ensure!(total == 2, "分组不完整");
    let key = format!("lab/runs/{t}/{}.parquet", hash(&out));
    s.store.put(&key.clone().into(), out.into()).await?;
    Ok(json!({"interval":interval,"arms":arms,"parquet":key,"policy":"paired-success-v1"}))
}
// Resample whole source records, retaining all questions and repetitions per record.
fn bootstrap(groups: &[(f64, usize)]) -> Value {
    let n = groups.len();
    if n < 10 {
        return json!({"records":n});
    }
    let mut rng = 42u64;
    let mut means = Vec::with_capacity(1000);
    for _ in 0..1000 {
        let mut total = 0.;
        let mut size = 0;
        for _ in 0..n {
            rng = rng.wrapping_mul(6364136223846793005).wrapping_add(1);
            let (delta, count) = groups[((rng as u128 * n as u128) >> 64) as usize];
            total += delta;
            size += count;
        }
        means.push(total / size as f64);
    }
    means.sort_by(f64::total_cmp);
    json!({"records":n,"lower":means[24],"upper":means[974],"excludes_zero":means[24]>0.||means[974]<0.})
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn paired_interval() {
        assert!(bootstrap(&[(1., 1); 9])["lower"].is_null());
        assert_eq!(bootstrap(&[(1., 2); 20])["upper"], 0.5);
        assert_eq!(bootstrap(&[(0., 2); 30])["excludes_zero"], false);
    }
    #[test]
    fn percentiles() {
        assert!(stats(&mut []).is_null());
        let r = stats(&mut [4., 2., 3., 1.]);
        assert_eq!(r["p50"], 2.0);
        assert_eq!(r["p95"], 4.0)
    }
}
