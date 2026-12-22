# 当前适配器目录

[适配器管理](http://127.0.0.1:30004/#adapters) · [统一读写协议](connector-design.md)

| 类型 | 目标 | 接入条件 |
| --- | --- | --- |
| knowledge | 本地文档索引 | 从已发布快照建立文本索引 |
| memory | 本地用户记忆 | 按发布和用户隔离检索 |
| knowledge_http | 外部知识库 | 实现统一 HTTP 协议 |
| memory_http | 外部记忆库 | 实现统一 HTTP 协议并隔离用户 |
| goweb | 自研知识库 | 服务根地址、仓库 ID、知识库 ID 和授权 |

数据来自 backend/src/gateway.rs。RAGFlow、WeKnora 等第三方产品需要协议转换服务或新增专用适配器。只在外部产品目录出现过的项目不算已接通。

运行时由运行时发现管理。MCP 工具目前只登记目录，Skills 用于补充 Agent 指令。两者都不能作为可发布文档的目标。
