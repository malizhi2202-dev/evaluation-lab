# 知识库与记忆库统一读写

[连接管理](http://127.0.0.1:30004/#registry) · [数据分发](http://127.0.0.1:30004/#gateway) · [可用协议](connector-catalog.md)

本地目标直接使用发布快照中的文本。外部服务需要配置根地址和认证环境变量引用，服务端按允许列表检查。正式环境用 POST /api/v1/connections 登记，POST /api/v1/connection-checks 探测。

```mermaid
sequenceDiagram
 participant U as 工作区
 participant A as Rust API
 participant W as 后台任务
 participant T as 目标库
 U->>A: 提交绑定和目标
 A-->>U: 返回发布任务
 W->>T: 按记录交付文件
 T-->>W: 返回目标文档编号
 W->>W: 保存交付映射
 U->>A: 指定发布版本和问题
 A->>T: 查询 Top K
 T-->>A: 返回命中与内容
 A-->>U: 关联来源记录
```

## 通用 HTTP 适配器

| 方法 | 请求 | 成功响应 |
| --- | --- | --- |
| GET /health | 连通性 | `{"ok":true}` |
| POST /write | multipart 文件 file，以及 namespace、subject、record 和幂等请求头 | `{"id":"doc-1","ready":true}` |
| POST /search | JSON 字段 namespace、subject、query、top_k | `{"hits":[{"id":"doc-1","content":"正文","score":1}]}` |

外部服务负责文件解析、切块、索引和就绪确认。记忆服务还需按 subject 隔离数据。再次提交同一交付时应识别幂等键。

## 自研 goweb_kb_platform

选择 goweb 并填写已绑定的 repository、kb。上传走 POST /api/v1/repositories/{repository}/documents，用返回的 task_id 查询 GET /api/v1/tasks/{task}。随后用业务探针向 POST /api/v1/kbs/{kb}/search 发起检索，核对返回文档编号。可用性取决于目标服务的部署、权限与仓库绑定。

[服务端环境配置示例](../frontend/README.md#接入外部服务)
