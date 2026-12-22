# DataFusion 百万行验证

在 Linux 上从本目录运行。使用 Rust 1.95.0、Python 3.11、NumPy 2.4.6、PyArrow 26.0.1 和 DataFusion 56.0.0。Cargo.lock 固定 Rust 依赖。已有 Python 基准结果时可跳过第二条命令。

```sh
cargo build --locked
python3 bench.py
python3 verify_native.py
```

- 输入为固定种子生成的 50 万对 A/B 记录，共 100 万行，分布在 17 个数据集，写成 4 个临时 Parquet 文件。验证结束后自动清理。
- Python 负责造数、传递 SQL 和对照结果。独立 Rust 进程直接读取 Parquet，使用 4 个 Tokio 工作线程和 4 个 DataFusion 目标分区。
- 分组查询按数据集和方案统计数量、正确数、Token 和耗时总量。配对查询按数据集和样本 ID 连接 A/B，统计节省 Token 总量与净增正确数。分位数查询对每组耗时排序，取从 1 开始的第 ceil(p × n) 项。
- 每条 SQL 在独立进程内执行 4 次，要求四次逐行一致，并与 NumPy 参考值、[Python 绑定基准](results/bench.json) 一致。额外核对总行数与配对数。全部通过才写入 [Rust 结果](results/native.json)。
- 首次和后续 3 次的耗时分别记录，median_ms 为后 3 次的中位数。计时从提交 SQL 到收集 Arrow 批次，排除生成数据、注册表及结果比对。峰值取 Linux VmHWM，涵盖整个 Rust 进程。调试构建的耗时不能代表生产吞吐量。
