use datafusion::arrow::array::{Array, Int64Array};
use datafusion::prelude::*;
use serde_json::json;
use std::{env, error::Error, fs, time::Instant};

#[tokio::main(worker_threads = 4)]
async fn main() -> Result<(), Box<dyn Error>> {
    let mut args = env::args().skip(1);
    let dir = args.next().ok_or("missing Parquet directory")?;
    let sql = args.next().ok_or("missing query")?;
    let ctx = SessionContext::new_with_config(SessionConfig::new().with_target_partitions(4));
    ctx.register_parquet("trials", &dir, ParquetReadOptions::default())
        .await?;
    let mut timings = Vec::new();
    let mut first = None;
    for _ in 0..4 {
        let start = Instant::now();
        let batches = ctx.sql(&sql).await?.collect().await?;
        timings.push(start.elapsed().as_secs_f64() * 1000.0);
        let mut rows = Vec::new();
        for batch in batches {
            use datafusion::arrow::{compute::cast, datatypes::DataType};
            let normalized = batch
                .columns()
                .iter()
                .map(|c| {
                    if !c.data_type().is_integer() {
                        return Err(format!("unexpected column type {:?}", c.data_type()).into());
                    }
                    Ok(cast(c, &DataType::Int64)?)
                })
                .collect::<Result<Vec<_>, Box<dyn Error>>>()?;
            let cols = normalized
                .iter()
                .map(|c| {
                    c.as_any()
                        .downcast_ref::<Int64Array>()
                        .ok_or("expected Int64")
                })
                .collect::<Result<Vec<_>, _>>()?;
            for i in 0..batch.num_rows() {
                if cols.iter().any(|c| c.is_null(i)) {
                    return Err("unexpected NULL".into());
                }
                rows.push(cols.iter().map(|c| c.value(i)).collect::<Vec<_>>());
            }
        }
        if let Some(expected) = &first {
            if expected != &rows {
                return Err("inconsistent query results".into());
            }
        } else {
            first = Some(rows);
        }
    }
    let status = fs::read_to_string("/proc/self/status")?;
    let peak_kib: f64 = status
        .lines()
        .find_map(|l| l.strip_prefix("VmHWM:"))
        .and_then(|s| s.split_whitespace().next())
        .ok_or("missing VmHWM")?
        .parse()?;
    let mut sorted = timings[1..].to_vec();
    sorted.sort_by(f64::total_cmp);
    println!(
        "{}",
        json!({
            "first_ms":timings[0], "repeats_ms":&timings[1..], "median_ms":sorted[1],
            "process_peak_mib":peak_kib/1024.0, "rows":first,
            "version":datafusion::DATAFUSION_VERSION,
            "debug_assertions":cfg!(debug_assertions)
        })
    );
    Ok(())
}
